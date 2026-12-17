export {};

interface JotBridgeConfig {
  url?: string;
  token?: string;
  barkUrl?: string;
  wecomUrl?: string;
  nudgeTime?: string;
  briefingTime?: string;
  briefingOn?: boolean;
  theme?: 'auto' | 'light' | 'dark';
  name?: string;
}

declare global {
  interface Window {
    jot?: {
      isElectron: boolean;
      platform: string;
      getConfig: () => Promise<JotBridgeConfig>;
      setConfig: (cfg: JotBridgeConfig) => Promise<JotBridgeConfig>;
      openMain: () => void;
      hideWidget: () => void;
      toggleWidget: () => void;
      onConfigChanged: (cb: (cfg: JotBridgeConfig) => void) => () => void;
    };
  }
}
