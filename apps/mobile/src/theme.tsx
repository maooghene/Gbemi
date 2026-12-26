import { Text as NativeText, type TextProps } from 'react-native';

export const colors = {
  night: '#07130f',
  panel: '#0f211b',
  line: '#24392f',
  cream: '#f6f1e4',
  muted: '#9db1a6',
  sun: '#ffb53d',
  danger: '#ff8a7a',
  road: '#4c6158',
};
export const display = 'Fraunces';

/** Text that is readable on the dark background unless a style says otherwise. */
export function Text({ style, ...props }: TextProps) {
  return <NativeText style={[{ color: colors.cream, fontSize: 15, lineHeight: 22 }, style]} {...props} />;
}
