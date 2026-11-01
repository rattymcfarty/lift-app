/**
 * One exercise in a picker / library list: demo thumbnail, name, the muscles
 * it trains, an info button, and a trailing state indicator.
 *
 * The 44 pt tile shows the bundled demo's still when the exercise has one, so
 * you can see at a glance which movements have a clip. Exercises without a
 * bundled still keep the primary-muscle icon; a published (runtime) clip has no
 * still without downloading the MP4, so it gets a small play badge instead.
 *
 * Selection (multi-select pickers) is deliberately loud: the row gets a purple
 * accent bar and tint, the name goes bold, and the trailing "+" becomes a
 * filled purple check — so a glance down the list shows exactly what's chosen.
 */
import type { JSX, ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { decodeStringArray, type Exercise } from '../../db/schema';
import { displayName, muscleLabel } from '../../kb/taxonomy';
import { resolveExerciseThumb } from '../../kb/exerciseDemo';
import { usePublishedDemoUrls } from '../../kb/VideoCatalogProvider';
import { useTheme } from '../../theme';
import { ActionIcon, IconTile, TaxonomyIcon } from '../icons';

/** Matches the tile every list row used before thumbnails. */
const TILE_SIZE = 44;

export interface ExercisePickRowProps {
  exercise: Exercise;
  /** 'select' = multi-select with check, 'add' = tap-to-add "+", 'browse' = chevron. */
  mode: 'select' | 'add' | 'browse';
  selected?: boolean;
  busy?: boolean;
  onPress: () => void;
  testID?: string;
  /** testID for the ⓘ button (flows rely on stable ids). */
  infoTestID?: string;
  /** Extra trailing content (rare). */
  trailing?: ReactNode;
}

export function ExercisePickRow({
  exercise,
  mode,
  selected = false,
  busy = false,
  onPress,
  testID,
  infoTestID,
  trailing,
}: ExercisePickRowProps): JSX.Element {
  const { theme } = useTheme();
  const t = theme.typography;
  const c = theme.colors;
  const primary = decodeStringArray(exercise.primaryMuscles);
  const muscles = primary.slice(0, 3).map((m) => muscleLabel(m)).join(', ');
  const iconId = primary[0] ?? 'Other';
  const demoId = exercise.kbId ?? exercise.id;
  const thumb = resolveExerciseThumb(demoId);
  // Published clips have no still (that would mean downloading the MP4), so
  // they are marked with a play badge on the muscle tile.
  const hasPublishedDemo = usePublishedDemoUrls(displayName(exercise), demoId).length > 0;
  const demoLabel = thumb || hasPublishedDemo ? ', has demo video' : '';

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${displayName(exercise)}${demoLabel}${selected ? ', selected' : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        paddingVertical: theme.spacing.sm,
        paddingRight: theme.spacing.sm,
        paddingLeft: theme.spacing.sm,
        borderBottomWidth: 1,
        borderBottomColor: c.border,
        borderLeftWidth: 4,
        borderLeftColor: selected ? c.accent : 'transparent',
        backgroundColor: selected ? c.surface : 'transparent',
        opacity: pressed || busy ? 0.75 : 1,
      })}
    >
      {thumb ? (
        <IconTile size={TILE_SIZE}>
          <Image
            testID={`exercise-thumb-${exercise.id}`}
            source={thumb}
            style={{ width: TILE_SIZE, height: TILE_SIZE }}
            resizeMode="cover"
            accessible
            accessibilityLabel={`${displayName(exercise)}, has demo video`}
          />
        </IconTile>
      ) : (
        <View style={{ width: TILE_SIZE, height: TILE_SIZE }}>
          <TaxonomyIcon kind="muscle" id={iconId} size={TILE_SIZE} />
          {hasPublishedDemo ? (
            <View
              testID={`exercise-video-badge-${exercise.id}`}
              accessible
              accessibilityLabel="Has demo video"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: c.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ActionIcon name="play" color={c.accentText} size={9} />
            </View>
          ) : null}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            color: selected ? c.accent : c.text,
            fontSize: t.size.row,
            fontWeight: selected ? t.weight.bold : t.weight.medium,
          }}
          numberOfLines={3}
        >
          {displayName(exercise)}
        </Text>
        <Text style={{ color: c.faint, fontSize: t.size.meta }} numberOfLines={1}>
          {muscles || exercise.category}
          {exercise.isCustom ? ' · custom' : ''}
        </Text>
      </View>
      <Pressable
        testID={infoTestID}
        onPress={() => router.push(`/exercises/${exercise.id}`)}
        accessibilityRole="button"
        accessibilityLabel={`About ${displayName(exercise)}`}
        hitSlop={8}
        style={{ padding: 4 }}
      >
        <Text style={{ color: c.faint, fontSize: t.size.body }}>ⓘ</Text>
      </Pressable>
      {trailing}
      {busy ? (
        <ActivityIndicator color={c.muted} size="small" />
      ) : mode === 'select' ? (
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: selected ? c.accent : 'transparent',
            borderWidth: selected ? 0 : 2,
            borderColor: c.border,
          }}
        >
          {selected ? (
            <Text style={{ color: c.accentText, fontSize: t.size.meta + 1, fontWeight: t.weight.bold }}>✓</Text>
          ) : null}
        </View>
      ) : mode === 'add' ? (
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c.surfaceMuted,
          }}
        >
          <Text style={{ color: c.text, fontSize: t.size.body, fontWeight: t.weight.bold }}>+</Text>
        </View>
      ) : (
        <Text style={{ color: c.faint, fontSize: t.size.body }}>›</Text>
      )}
    </Pressable>
  );
}
