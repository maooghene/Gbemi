import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { colors } from './theme';

type Point = readonly [number, number];
/** Two curves, Lagos to Sagamu and Sagamu to Ibadan, on a 360 by 220 drawing. */
const curves: readonly (readonly [Point, Point, Point, Point])[] = [
  [[28, 185], [90, 190], [110, 112], [180, 112]],
  [[180, 112], [250, 112], [270, 40], [332, 40]],
];
const route = 'M28 185 C90 190 110 112 180 112 C250 112 270 40 332 40';

const samples = curves.flatMap(([a, b, c, d], n) =>
  Array.from({ length: n ? 20 : 21 }, (_, i) => {
    const t = (i + (n ? 1 : 0)) / 20;
    const u = 1 - t;
    const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    const slope = (k: 0 | 1) => 3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k]);
    return { x: at(0), y: at(1), angle: (Math.atan2(slope(1), slope(0)) * 180) / Math.PI };
  }),
);
const steps = samples.map((_, i) => i / (samples.length - 1));

export function RoadMap() {
  const [width, setWidth] = useState(0);
  const drive = useRef(new Animated.Value(0)).current;
  const scale = width / 360;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    let gone = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (gone) return;
      if (reduce) return drive.setValue(0.5);
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(drive, { toValue: 1, duration: 6000, easing: Easing.linear, useNativeDriver: true }),
          Animated.delay(1000),
        ]),
      );
      loop.start();
    });
    return () => {
      gone = true;
      loop?.stop();
    };
  }, [drive]);

  return (
    <View
      style={{ aspectRatio: 360 / 220 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel="A car travelling from Lagos through Sagamu to Ibadan"
    >
      <Svg width="100%" height="100%" viewBox="0 0 360 220">
        <G fill="none" stroke={colors.road} strokeLinecap="round" opacity={0.45}>
          <Path d="M-10 70 C80 50 140 60 180 112 S260 200 372 190" strokeWidth={7} />
          <Path d="M150 -10 C150 70 210 140 200 232" strokeWidth={4} />
          <Circle cx={158} cy={92} r={20} strokeWidth={3} />
          <Circle cx={204} cy={132} r={20} strokeWidth={3} />
        </G>
        <Path d={route} fill="none" stroke={colors.road} strokeWidth={12} strokeLinecap="round" />
        <Path d={route} fill="none" stroke={colors.sun} strokeWidth={5} strokeLinecap="round" />
        {(
          [
            ['Lagos', 28, 185, 24],
            ['Sagamu', 180, 112, -16],
            ['Ibadan', 332, 40, 26],
          ] as const
        ).map(([name, x, y, dy]) => (
          <G key={name}>
            <Circle cx={x} cy={y} r={7} fill={colors.night} stroke={colors.cream} strokeWidth={3} />
            <SvgText x={x} y={y + dy} textAnchor="middle" fill={colors.cream} fontSize={13} fontWeight="600">
              {name}
            </SvgText>
          </G>
        ))}
      </Svg>
      {width > 0 && (
        <Animated.View
          style={{
            position: 'absolute',
            left: -13,
            top: -7.5,
            width: 26,
            height: 15,
            borderRadius: 6,
            backgroundColor: colors.cream,
            transform: [
              { translateX: drive.interpolate({ inputRange: steps, outputRange: samples.map((s) => s.x * scale) }) },
              { translateY: drive.interpolate({ inputRange: steps, outputRange: samples.map((s) => s.y * scale) }) },
              { rotate: drive.interpolate({ inputRange: steps, outputRange: samples.map((s) => `${s.angle}deg`) }) },
            ],
          }}
        >
          <View style={{ position: 'absolute', right: 5, top: 2, width: 6, height: 11, borderRadius: 2, backgroundColor: colors.night }} />
        </Animated.View>
      )}
    </View>
  );
}
