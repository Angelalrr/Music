export function EqualizerBars({
  playing = true,
  color = 'white',
  size = 'sm',
}: {
  playing?: boolean;
  color?: 'white' | 'accent';
  size?: 'sm' | 'md';
}) {
  const barColor = color === 'accent' ? 'bg-[var(--am-accent)]' : 'bg-white';
  const height = size === 'sm' ? 'h-3' : 'h-3.5';
  const barWidth = size === 'sm' ? 'w-[2.5px]' : 'w-[3px]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end gap-[2px] ${height} ${playing ? 'am-eq-playing' : ''}`}
    >
      <span className={`am-eq-bar am-eq-bar-1 ${barWidth} h-full rounded-full ${barColor} ${!playing ? 'scale-y-[0.3]' : ''}`} />
      <span className={`am-eq-bar am-eq-bar-2 ${barWidth} h-full rounded-full ${barColor} ${!playing ? 'scale-y-[0.55]' : ''}`} />
      <span className={`am-eq-bar am-eq-bar-3 ${barWidth} h-full rounded-full ${barColor} ${!playing ? 'scale-y-[0.35]' : ''}`} />
    </span>
  );
}
