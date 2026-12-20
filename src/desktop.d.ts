export {};

declare global {
  interface Window {
    voxaDesktop?: {
      isDesktop?: boolean;
      pickScreen: () => Promise<string | null>;
    };
  }
}
