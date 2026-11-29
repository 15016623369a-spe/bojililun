export type Metadata = {
  title?: string;
  description?: string;
  appleWebApp?: Record<string, unknown>;
  icons?: Record<string, unknown>;
};

export type Viewport = {
  width?: string;
  initialScale?: number;
  themeColor?: string;
};
