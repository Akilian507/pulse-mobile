/** @type {import('@capacitor/cli').CapacitorConfig} */
const config = {
  appId: 'com.iliyan.pulse',
  appName: 'Pulse',
  webDir: 'www',
  bundledWebRuntime: false,
  backgroundColor: '#06090f',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#06090f',
      showSpinner: false
    }
  }
};

export default config;
