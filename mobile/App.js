import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Pressable, StatusBar as NativeStatusBar, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import { useKeepAwake } from 'expo-keep-awake';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import gameHtml, { NATIVE_TEXT } from './generated/game';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { bannerUnitId, useNativeServices } from './services/useNativeServices';
import { webSafeAreaScript } from './services/display';
import { createGameLoader } from './services/gameLoader';

const BASE_URL = 'https://frameit.local/';
const SPORTS = ['calcio', 'basket', 'boxe', 'tennis', 'pallavolo', 'golf', 'ciclismo', 'vela'];
const LANGUAGES = ['en', 'it', 'es', 'fr', 'de'];

function restoreFullscreen() {
  NativeStatusBar.setHidden(true);
  void NavigationBar.setVisibilityAsync('hidden').catch(() => {});
}

function Game() {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const webview = useRef(null);
  const services = useNativeServices(webview, restoreFullscreen);
  const safeAreaScript = useMemo(() => webSafeAreaScript(insets), [insets.left, insets.right]);
  const [sport, setSport] = useState('calcio');
  // No initial URL language: the WebView can restore its saved choice on cold launch.
  const [language, setLanguage] = useState(null);
  const [uiLanguage, setUiLanguage] = useState('en');
  const [session, setSession] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const loader = useMemo(() => createGameLoader({
    session,
    html: gameHtml.replace('<head>', () => `<head><script>history.replaceState(null,'','?sport=${sport}${language ? '&lang=' + language : ''}');</script>`),
    inject: script => webview.current?.injectJavaScript(script),
    onReady: () => {
      console.info('[Frame It] Game ready');
      setLoading(false);
    },
    onFailure: reason => {
      console.warn('[Frame It] Game startup:', reason);
      setLoading(false);
      setError('Impossibile caricare il gioco. Tocca Riprova.');
    },
  }), [session, sport, language]);
  // Keep the same HTTPS origin and saved games, without sending a giant HTML prop.
  const source = useMemo(() => ({ baseUrl: BASE_URL, html: loader.bootstrap }), [loader]);

  useEffect(() => {
    loader.setActive(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', state => loader.setActive(state === 'active'));
    return () => { subscription.remove(); loader.dispose(); };
  }, [loader]);

  useEffect(() => {
    restoreFullscreen();
    // Let Android's Back button leave the app, not navigate an inline document.
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => back.remove();
  }, []);

  useEffect(() => {
    if (loading || error) return;
    // document.open replaces the bootstrap root and its listeners/styles.
    webview.current?.injectJavaScript(safeAreaScript);
    services.sync();
    const active = AppState.currentState === 'active' && !services.showingAd();
    webview.current?.injectJavaScript(`window.dispatchEvent(new Event('frameit:${active ? 'resume' : 'pause'}'));true;`);
  }, [safeAreaScript, session, loading, error, services.sync]);

  const restart = (nextSport = sport) => {
    if (services.showingAd()) return;
    services.reset();
    setError(null);
    setLoading(true);
    setSport(nextSport);
    setSession(current => current + 1);
  };

  const onMessage = ({ nativeEvent }) => {
    try {
      const message = JSON.parse(nativeEvent.data);
      if (loader.handle(message)) return;
      if (services.handle(message)) return;
      if (message.type === 'select-sport' && SPORTS.includes(message.sport)) restart(message.sport);
      else if (message.type === 'restart') restart();
      else if (message.type === 'language-ready' && LANGUAGES.includes(message.language)) setUiLanguage(message.language);
      else if (message.type === 'set-language' && LANGUAGES.includes(message.language)) {
        setLanguage(message.language);
        setUiLanguage(message.language);
        restart();
      }
    } catch { /* Ignore malformed messages; the container accepts only known actions. */ }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar hidden />
      {!error && <WebView
        key={session}
        ref={webview}
        source={source}
        style={styles.webview}
        injectedJavaScriptBeforeContentLoaded={safeAreaScript}
        injectedJavaScript={safeAreaScript}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank' || url === BASE_URL || url.startsWith(BASE_URL + '?')}
        javaScriptEnabled
        domStorageEnabled
        androidLayerType="hardware"
        allowFileAccess={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        scrollEnabled={false}
        overScrollMode="never"
        textZoom={100}
        onMessage={onMessage}
        onLoadEnd={() => {
          // onLoadEnd also fires for an empty document; wait for game-ready.
          webview.current?.injectJavaScript('window.__frameitBoot?.start();true;');
          services.sync();
          const active = AppState.currentState === 'active' && !services.showingAd();
          webview.current?.injectJavaScript(`window.dispatchEvent(new Event('frameit:${active ? 'resume' : 'pause'}'));true;`);
        }}
        onError={() => loader.fail('WebView load failed')}
        onRenderProcessGone={() => loader.fail('WebView renderer exited')}
      />}
      {!loading && !error && services.bannerVisible && <View style={[styles.banner, { paddingLeft: insets.left, paddingRight: insets.right }]}><BannerAd
        unitId={bannerUnitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        onAdFailedToLoad={failure => console.warn('[Frame It] Banner:', failure)}
      /></View>}
      {loading && !error && <View style={styles.overlay}><ActivityIndicator size="large" color="#ffd23f" /><Text style={styles.text}>FRAME IT</Text></View>}
      {error && <View style={styles.overlay}><Text style={styles.text}>{NATIVE_TEXT[uiLanguage][error] ?? error}</Text><Pressable style={styles.button} onPress={() => restart()}><Text style={styles.buttonText}>{NATIVE_TEXT[uiLanguage]['Riprova']}</Text></Pressable></View>}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><Game /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#07112b' },
  webview: { flex: 1, backgroundColor: '#07112b' },
  banner: { alignItems: 'center', backgroundColor: '#07112b' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#07112b', padding: 32, gap: 20 },
  text: { color: '#ecf2fa', fontSize: 20, textAlign: 'center' },
  button: { backgroundColor: '#ffd23f', paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12 },
  buttonText: { color: '#07112b', fontSize: 18, fontWeight: 'bold' },
});
