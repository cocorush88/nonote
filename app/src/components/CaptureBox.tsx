import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useStore } from '../data/store';
import type { Item } from '../types';
import { fileToDataUrl } from '../lib/photo';
import { Icon } from './Icons';

const MAX_PHOTOS = 4;
const VOICE_MAX_SEC = 60;
const VOICE_CANCEL_PX = 64;
const VOICE_MIN_BYTES = 400;

function canRecordAudio(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined'
  );
}

function pickAudioMime(): string {
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const m of list) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error('录音读取失败'));
    fr.readAsDataURL(blob);
  });
}

function fmtSec(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

interface VoiceSession {
  active: boolean;
  cancelled: boolean;
  cancelArmed: boolean;
  rec: MediaRecorder | null;
  stream: MediaStream | null;
  chunks: Blob[];
  startedAt: number;
  timer: number;
  mime: string;
}

interface Receipt {
  text: string;
  n: number;
  created?: string[];
  item?: Item | null;
  queued?: boolean;
}

export function CaptureBox({
  compact = false,
  hero = false,
  onOpen,
}: {
  compact?: boolean;
  hero?: boolean;
  onOpen?: (it: Item) => void;
}) {
  const s = useStore();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const photosRef = useRef<string[]>([]);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [canRecord] = useState(() => canRecordAudio());
  const [voiceMode, setVoiceMode] = useState(false);
  const [holding, setHolding] = useState(false);
  const [cancelHint, setCancelHint] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const receiptSeq = useRef(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<VoiceSession | null>(null);
  const holdPointerRef = useRef<number | null>(null);
  const holdStartYRef = useRef(0);
  const wantFocusRef = useRef(false);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const typing = el?.tagName === 'TEXTAREA' || el?.tagName === 'INPUT';
      if (e.key === '/' && !typing) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    const max = compact ? 120 : 200;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    if (wantFocusRef.current) {
      wantFocusRef.current = false;
      el.focus();
    }
  }, [text, compact, voiceMode]);

  useEffect(() => {
    if (!receipt) return;
    const t = window.setTimeout(() => {
      setReceipt((cur) => (cur && cur.n === receipt.n ? null : cur));
    }, 7000);
    return () => window.clearTimeout(t);
  }, [receipt]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (!session) return;
      session.cancelled = true;
      window.clearInterval(session.timer);
      try {
        if (session.rec && session.rec.state !== 'inactive') session.rec.stop();
      } catch {
        /* ignore */
      }
      if (session.stream) {
        for (const t of session.stream.getTracks()) t.stop();
        session.stream = null;
      }
    },
    []
  );

  const addPhotos = async (files: File[]) => {
    const imgs = files.filter(
      (f) => f.type.startsWith('image/') || (!f.type && /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(f.name || ''))
    );
    if (!imgs.length) return;
    const room = MAX_PHOTOS - photosRef.current.length;
    if (room <= 0) {
      s.toast(`最多放 ${MAX_PHOTOS} 张图`);
      return;
    }
    const take = imgs.slice(0, room);
    if (imgs.length > room) s.toast(`一次最多 ${MAX_PHOTOS} 张图，多余的已忽略`);
    setReading(true);
    try {
      const urls: string[] = [];
      for (const f of take) {
        try {
          urls.push(await fileToDataUrl(f));
        } catch {
          /* skip unreadable file */
        }
      }
      if (urls.length) {
        setPhotos((cur) => [...cur, ...urls].slice(0, MAX_PHOTOS));
      } else {
        s.toast('这些图片读不了，换一张试试');
      }
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onPick = (list: FileList | null) => {
    const files = Array.from(list || []);
    if (fileRef.current) fileRef.current.value = '';
    if (files.length) addPhotos(files);
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (!files.length && e.clipboardData?.files?.length) {
      files.push(...Array.from(e.clipboardData.files));
    }
    const imgs = files.filter(
      (f) => f.type.startsWith('image/') || (!f.type && /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(f.name || ''))
    );
    if (imgs.length) {
      e.preventDefault();
      addPhotos(imgs);
    }
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
      e.preventDefault();
      if (!dragging) setDragging(true);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) addPhotos(files);
  };

  const runCapture = async (t: string, pics: string[]) => {
    try {
      const r = await s.capture(t, pics);
      setText('');
      setPhotos([]);
      if (r.reply) {
        receiptSeq.current += 1;
        setReceipt({
          text: r.reply,
          n: receiptSeq.current,
          created: r.created,
          item: r.items[0] || null,
          queued: r.queued,
        });
      }
      if (!voiceMode) requestAnimationFrame(() => ref.current?.focus());
    } catch {
      /* toast already shown */
    }
  };

  const submit = async () => {
    if ((!text.trim() && !photos.length) || s.busy || reading || transcribing) return;
    await runCapture(text, photos);
  };

  const toggleVoiceMode = () => {
    if (holding || transcribing) return;
    if (voiceMode) {
      wantFocusRef.current = true;
      setVoiceMode(false);
      return;
    }
    if (!canRecord) {
      s.toast('这个浏览器不支持录音，换 Safari / Chrome 试试');
      return;
    }
    if (s.mode === 'local') {
      s.toast('语音输入要先连接 Supabase（设置里填项目地址和令牌）');
      return;
    }
    setVoiceMode(true);
  };

  const uploadVoice = async (blob: Blob) => {
    setTranscribing(true);
    try {
      let dataUrl = await blobToDataUrl(blob);
      if (!/^data:audio\//i.test(dataUrl)) {
        const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        dataUrl = `data:${blob.type || 'audio/webm'};base64,${b64}`;
      }
      const heard = await s.transcribe(dataUrl);
      if (!heard) return;
      const draft = text.trim();
      await runCapture(draft ? `${draft} ${heard}` : heard, photosRef.current);
    } catch {
      s.toast('语音处理失败，再试一次');
    } finally {
      setTranscribing(false);
    }
  };

  const stopSession = (session: VoiceSession | null, cancel: boolean) => {
    if (!session) return;
    session.active = false;
    if (cancel) session.cancelled = true;
    holdPointerRef.current = null;
    window.clearInterval(session.timer);
    setHolding(false);
    setCancelHint(false);
    if (session.rec && session.rec.state !== 'inactive') {
      try {
        session.rec.stop();
      } catch {
        /* ignore */
      }
      return;
    }
    if (session.stream) {
      for (const t of session.stream.getTracks()) t.stop();
      session.stream = null;
    }
    if (sessionRef.current === session) sessionRef.current = null;
  };

  const startHold = async (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (holding || transcribing || s.busy || reading) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    holdPointerRef.current = e.pointerId;
    holdStartYRef.current = e.clientY;
    setCancelHint(false);
    setRecSec(0);
    setHolding(true);

    const session: VoiceSession = {
      active: true,
      cancelled: false,
      cancelArmed: false,
      rec: null,
      stream: null,
      chunks: [],
      startedAt: Date.now(),
      timer: 0,
      mime: '',
    };
    sessionRef.current = session;
    session.timer = window.setInterval(() => {
      if (sessionRef.current !== session) return;
      const sec = Math.floor((Date.now() - session.startedAt) / 1000);
      setRecSec(Math.min(sec, VOICE_MAX_SEC));
      if (sec >= VOICE_MAX_SEC) stopSession(session, session.cancelArmed);
    }, 200);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (sessionRef.current !== session || session.cancelled || !session.active) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      session.stream = stream;
      const mime = pickAudioMime();
      session.mime = mime;
      let rec: MediaRecorder;
      try {
        rec = mime
          ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 })
          : new MediaRecorder(stream);
      } catch {
        rec = new MediaRecorder(stream);
      }
      session.rec = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) session.chunks.push(ev.data);
      };
      rec.onerror = () => {
        if (!session.cancelled) s.toast('录音出错了，再试一次');
        stopSession(session, true);
      };
      rec.onstop = () => {
        window.clearInterval(session.timer);
        if (session.stream) {
          for (const t of session.stream.getTracks()) t.stop();
          session.stream = null;
        }
        if (sessionRef.current === session) sessionRef.current = null;
        setHolding(false);
        setCancelHint(false);
        if (session.cancelled) return;
        const type = rec.mimeType || session.mime || 'audio/webm';
        const blob = new Blob(session.chunks, { type });
        if (blob.size < VOICE_MIN_BYTES) {
          s.toast('说话时间太短了，按住多说一会儿');
          return;
        }
        void uploadVoice(blob);
      };
      rec.start();
    } catch (err) {
      window.clearInterval(session.timer);
      if (session.stream) {
        for (const t of session.stream.getTracks()) t.stop();
        session.stream = null;
      }
      if (sessionRef.current === session) sessionRef.current = null;
      holdPointerRef.current = null;
      setHolding(false);
      setCancelHint(false);
      const name = (err as DOMException)?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        s.toast('麦克风权限被拒了，去浏览器或系统设置里允许麦克风');
      } else if (name === 'NotFoundError') {
        s.toast('没找到麦克风');
      } else {
        s.toast((err as Error)?.message || '录音启动失败，再试一次');
      }
    }
  };

  const moveHold = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (holdPointerRef.current !== e.pointerId) return;
    const session = sessionRef.current;
    if (!session) return;
    const armed = holdStartYRef.current - e.clientY >= VOICE_CANCEL_PX;
    if (armed !== session.cancelArmed) {
      session.cancelArmed = armed;
      setCancelHint(armed);
    }
  };

  const endHold = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (holdPointerRef.current !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const session = sessionRef.current;
    if (!session) {
      holdPointerRef.current = null;
      setHolding(false);
      return;
    }
    stopSession(session, session.cancelArmed);
  };

  const cancelHold = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (holdPointerRef.current !== e.pointerId) return;
    const session = sessionRef.current;
    stopSession(session, true);
  };

  const placeholder = compact
    ? '记点什么…'
    : hero
      ? '说点什么：任务、想法、科研进展、梦、记一笔收支…'
      : '想起什么就说什么：任务、ddl、科研进展、花了 / 收到多少钱、做了一个梦…';

  return (
    <div
      className={`capture ${compact ? 'compact' : ''} ${hero ? 'hero' : ''} ${dragging ? 'dragging' : ''} ${
        holding ? 'recording' : ''
      }`}
      onDragOver={onDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <div className="capture-spark">
        <Icon name="sparkles" size={compact ? 16 : hero ? 20 : 18} />
      </div>
      <div className="capture-main">
        {voiceMode ? (
          <button
            type="button"
            className={`voice-hold ${holding ? 'holding' : ''} ${cancelHint ? 'cancel' : ''} ${
              transcribing ? 'busy' : ''
            }`}
            disabled={transcribing || s.busy || reading}
            onPointerDown={startHold}
            onPointerMove={moveHold}
            onPointerUp={endHold}
            onPointerCancel={cancelHold}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="按住说话，松开发送，上滑取消"
          >
            {transcribing ? (
              <>
                <span className="spinner dark" />
                正在转文字…
              </>
            ) : holding ? (
              cancelHint ? (
                '松开 取消'
              ) : (
                <>
                  <span className="voice-dot" />
                  松开 发送 · {fmtSec(recSec)}
                </>
              )
            ) : (
              <>
                <Icon name="mic" size={16} />
                按住 说话
              </>
            )}
          </button>
        ) : (
          <textarea
            ref={ref}
            rows={1}
            value={text}
            placeholder={placeholder}
            onChange={(e) => setText(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
        )}
        {photos.length > 0 && (
          <div className="capture-attach-list">
            {photos.map((p, i) => (
              <div className="capture-attach" key={i}>
                <img src={p} alt={`待上传的图片 ${i + 1}`} />
                <button
                  type="button"
                  onClick={() => setPhotos((cur) => cur.filter((_, idx) => idx !== i))}
                  aria-label="移除图片"
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS && (
              <button
                type="button"
                className="capture-add-more"
                onClick={() => fileRef.current?.click()}
                aria-label="再加一张图片"
              >
                ＋
              </button>
            )}
          </div>
        )}
        {receipt && (
          <div className="capture-receipt" key={receipt.n} role="status" aria-live="polite">
            <Icon name="sparkles" size={12} />
            <span className="capture-receipt-text">{receipt.text}</span>
            <span className="capture-receipt-acts">
              {receipt.item && !receipt.queued && onOpen && (
                <button
                  type="button"
                  className="receipt-act"
                  onClick={() => {
                    const it = receipt.item;
                    setReceipt(null);
                    if (it) onOpen(it);
                  }}
                >
                  编辑
                </button>
              )}
              {receipt.created && receipt.created.length > 0 && (
                <button
                  type="button"
                  className="receipt-act"
                  onClick={() => {
                    const ids = receipt.created || [];
                    setReceipt(null);
                    s.undoCapture(ids);
                  }}
                >
                  撤销
                </button>
              )}
              <button
                type="button"
                className="receipt-act icon"
                onClick={() => setReceipt(null)}
                aria-label="关闭回执"
              >
                <Icon name="close" size={11} />
              </button>
            </span>
          </div>
        )}
      </div>
      <div className="capture-actions">
        {canRecord && !compact && (
          <button
            type="button"
            className={`capture-photo capture-mic ${voiceMode ? 'on' : ''}`}
            onClick={toggleVoiceMode}
            disabled={holding || transcribing || reading || s.busy}
            aria-label={voiceMode ? '切换到键盘输入' : '语音输入'}
            title={voiceMode ? '切换到键盘输入' : '语音输入：按住说话，松开发送'}
          >
            <Icon name={voiceMode ? 'keyboard' : 'mic'} size={16} />
          </button>
        )}
        <button
          type="button"
          className="capture-photo"
          onClick={() => fileRef.current?.click()}
          disabled={reading}
          aria-label="添加图片"
          title={`发张截图或照片，我来整理（最多 ${MAX_PHOTOS} 张，可粘贴或拖进来）`}
        >
          {reading ? <span className="spinner dark" /> : <Icon name="camera" size={17} />}
          {photos.length > 0 && <span className="capture-photo-count">{photos.length}</span>}
        </button>
        {!voiceMode && (
          <button
            type="button"
            className="capture-send"
            disabled={(!text.trim() && !photos.length) || s.busy || reading}
            onClick={submit}
            aria-label="记下"
          >
            {s.busy ? <span className="spinner" /> : <Icon name="arrowUp" size={16} />}
          </button>
        )}
      </div>
      {holding && (
        <div className={`voice-overlay ${cancelHint ? 'cancel' : ''}`} role="status" aria-live="polite">
          {cancelHint ? (
            <>
              <span>松开手指，取消发送</span>
              <em>上滑已触发</em>
            </>
          ) : (
            <>
              <span className="voice-overlay-dot" />
              <span>正在听… {fmtSec(recSec)}</span>
              <em>上滑取消</em>
            </>
          )}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => onPick(e.target.files)}
      />
    </div>
  );
}
