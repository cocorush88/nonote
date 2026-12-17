import type { BriefingWeather } from '../data/adapter';

export function WeatherWidget({ w }: { w: BriefingWeather }) {
  const hasWet = w.hours.some((h) => h.wet);
  return (
    <div className="ww">
      <div className="ww-top">
        <div className="ww-headline">
          <div className="ww-city">📍 {w.city}</div>
          <div className="ww-summary">
            {w.summary} · 最高 {w.hi}° 最低 {w.lo}°
          </div>
        </div>
        {w.temp != null && (
          <div className="ww-now">
            <span className="ww-now-icon">{w.icon}</span>
            <span className="ww-now-temp">{w.temp}°</span>
          </div>
        )}
      </div>
      {w.temp != null && (
        <div className="ww-feels">
          现在 {w.summary}
          {w.feels != null && Math.abs(w.feels - w.temp) >= 1 ? ` · 体感 ${w.feels}°` : ''}
        </div>
      )}

      {w.hours.length > 0 && (
        <div className="ww-hours-head">
          <span>逐时 · 每 2 小时</span>
          {hasWet && (
            <span className="ww-legend">
              <i />
              亮格 = 有雨时段
            </span>
          )}
        </div>
      )}

      {w.hours.length > 0 && (
        <div className="ww-hours">
          {w.hours.map((h) => (
            <div className={`ww-hour ${h.wet ? 'wet' : ''}`} key={h.time}>
              <span className="ww-h-time">{h.time}</span>
              <span className="ww-h-icon">{h.icon}</span>
              <span className="ww-h-temp">{h.temp}°</span>
              <span className="ww-h-pop">{h.pop >= 20 ? `${h.pop}%` : ''}</span>
            </div>
          ))}
        </div>
      )}

      {(w.tip || w.wind || w.air || w.tomorrow) && (
        <div className="ww-foot">
          {w.tip && <div className="ww-tip">🌂 {w.tip}</div>}
          <div className="ww-meta">
            {w.wind && <span>💨 {w.wind}</span>}
            {w.air && <span>🍃 {w.air}</span>}
            {w.tomorrow && <span>明天 {w.tomorrow}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
