import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.svc.arbeitszeit',
  appName: 'Arbeitszeit',
  webDir: 'dist',
  server: { androidScheme: 'https' },
};

export default config;
