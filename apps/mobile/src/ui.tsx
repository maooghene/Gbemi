import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputProps,
} from 'react-native';

/** Every screen shrinks above the keyboard and scrolls the box being typed in into view. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      // Wait for the screen to finish shrinking before measuring.
      timer = setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const content = scroll.current?.getInnerViewRef();
        if (!input || !content) return;
        input.measureLayout(content, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 100), animated: true }));
      }, 100);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  return (
    <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <ScrollView ref={scroll} contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>Gbèmí</Text>
        <Text style={styles.title}>{title}</Text>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} autoCapitalize="none" accessibilityLabel={label} {...input} />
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
