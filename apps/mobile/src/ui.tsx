import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Logo } from './Logo';
import { colors, display, Text } from './theme';

const Reveal = createContext<() => void>(() => {});

/**
 * Keeps the box being typed in above the keyboard. It adds room below the form as tall as the
 * keyboard, then scrolls the box near the top. This does not rely on Android resizing the window.
 */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  // Room taken by the status bar and the phone's own buttons.
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [keyboard, setKeyboard] = useState(0);

  const reveal = useCallback(() => {
    clearTimeout(timer.current);
    // Wait for the extra room and the keyboard to be in place before measuring.
    timer.current = setTimeout(() => {
      TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, offset.current + y - 140), animated: true });
      });
    }, 250);
  }, []);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboard(event.endCoordinates.height);
      reveal();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      clearTimeout(timer.current);
      shown.remove();
      hidden.remove();
    };
  }, [reveal]);

  return (
    <Reveal.Provider value={reveal}>
      <ScrollView
        ref={scroll}
        style={styles.fill}
        contentContainerStyle={[styles.screen, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 64 + keyboard }]}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
      >
        <View style={styles.brandRow}>
          <Logo />
        </View>
        <Text style={styles.title}>{title}</Text>
        {children}
      </ScrollView>
    </Reveal.Provider>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  const reveal = useContext(Reveal);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor={colors.muted} selectionColor={colors.sun} keyboardAppearance="dark" autoCapitalize="none" accessibilityLabel={label} {...input} onFocus={reveal} />
    </View>
  );
}

/** A button that shows the error and blocks double taps. */
export function Submit({ title, action }: { title: string; action: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function press() {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={[styles.button, busy && styles.busy]} disabled={busy} onPress={press} accessibilityRole="button">
        <Text style={styles.buttonText}>{busy ? 'Please wait…' : title}</Text>
      </Pressable>
    </View>
  );
}

export function TextButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.quiet, pressed && styles.busy]}>
      <Text style={styles.quietText}>{title}</Text>
    </Pressable>
  );
}

/** A large choice on the home screen. */
export function Tile({ title, text, onPress }: { title: string; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.tile, pressed && styles.busy]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.tileTitle}>{title}</Text>
        <Text style={styles.muted}>{text}</Text>
      </View>
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path d="M4 12h16M13 5l7 7-7 7" stroke={colors.sun} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.night },
  screen: { flexGrow: 1, padding: 20, backgroundColor: colors.night },
  brandRow: { marginBottom: 24 },
  title: { fontFamily: display, fontSize: 32, lineHeight: 40, marginBottom: 20 },
  field: { marginBottom: 16 },
  label: { marginBottom: 6, color: colors.muted, fontSize: 14 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, fontSize: 16, backgroundColor: colors.panel, color: colors.cream },
  button: { backgroundColor: colors.sun, borderRadius: 999, padding: 15, alignItems: 'center' },
  busy: { opacity: 0.6 },
  buttonText: { color: colors.night, fontWeight: '700', fontSize: 16 },
  error: { color: colors.danger, marginBottom: 12 },
  quiet: { marginTop: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center' },
  quietText: { color: colors.sun, fontWeight: '600' },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel },
  tileTitle: { fontWeight: '700', fontSize: 16 },
  muted: { color: colors.muted, fontSize: 14 },
  card: { marginBottom: 16, gap: 6, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel },
});
