import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputProps,
} from 'react-native';

const Reveal = createContext<() => void>(() => {});

/**
 * Keeps the box being typed in above the keyboard. It adds room below the form as tall as the
 * keyboard, then scrolls the box near the top. This does not rely on Android resizing the window.
 */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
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
        contentContainerStyle={[styles.screen, { paddingBottom: 24 + keyboard }]}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
      >
        <Text style={styles.brand}>Gbèmí</Text>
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
      <TextInput style={styles.input} autoCapitalize="none" accessibilityLabel={label} {...input} onFocus={reveal} />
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
    <Pressable onPress={onPress} accessibilityRole="button">
      <Text style={styles.link}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#fafaf9' },
  screen: { flexGrow: 1, padding: 24, paddingTop: 72, backgroundColor: '#fafaf9' },
  brand: { color: '#047857', fontWeight: '600' },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 24, color: '#1c1917' },
  field: { marginBottom: 16 },
  label: { marginBottom: 4, fontWeight: '500', color: '#1c1917' },
  input: { borderWidth: 1, borderColor: '#d6d3d1', borderRadius: 8, padding: 12, fontSize: 16, backgroundColor: '#fff', color: '#1c1917' },
  button: { backgroundColor: '#047857', borderRadius: 8, padding: 14, alignItems: 'center' },
  busy: { opacity: 0.6 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  error: { color: '#b91c1c', marginBottom: 12 },
  link: { color: '#047857', marginTop: 16, textDecorationLine: 'underline' },
});
