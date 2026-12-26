import { Text as NativeText, type TextProps } from 'react-native';

export const colors = {
  night: '#08251a',
  panel: '#0f4d36',
  line: '#236b4e',
  cream: '#f3f5f2',
  muted: '#b4cdc1',
  sun: '#e3a621',
  danger: '#ff8a7a',
  road: '#5b8a75',
};
export const display = 'Fraunces';

/** Text that is readable on the dark background unless a style says otherwise. */
export function Text({ style, ...props }: TextProps) {
  return <NativeText style={[{ color: colors.cream, fontSize: 15, lineHeight: 22 }, style]} {...props} />;
}
