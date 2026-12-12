import { Pressable, StyleSheet, View } from 'react-native';

import { Radius } from '@/constants/theme';
import { usePalette } from '@/hooks/use-palette';

import { Text } from './text';

/**
 * One of several options, shown as a wrapping row of chips. For choices with
 * too many words for `Segmented`: a ration card's colour, a policy's kind.
 */
export function OptionChips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  const palette = usePalette();
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(option.value)}
            style={[
              styles.chip,
              {
                borderColor: on ? palette.indigo : palette.line,
                backgroundColor: on ? palette.indigoSoft : palette.card,
              },
            ]}>
            <Text weight={on ? 'bold' : 'regular'}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: Radius.icon, paddingVertical: 10, paddingHorizontal: 14 },
});
