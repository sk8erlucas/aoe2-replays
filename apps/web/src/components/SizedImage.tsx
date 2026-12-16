type Props = {
  /** Widths of the files, biggest last. Every one but the last ends in "-<width>". */
  widths: number[];
  /** The biggest file, without ".webp". */
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  width?: number;
  height?: number;
  /** The picture people see first: the browser asks for it before anything else. */
  priority?: boolean;
};

/**
 * A picture with a smaller file for phones. next/image only writes the sizes
 * when its optimizer is on, and ours is off (next.config.ts).
 */
export function SizedImage({ widths, src, priority = false, ...props }: Props) {
  const last = widths[widths.length - 1];
  const srcSet = widths.map((w) => `${src}${w === last ? "" : `-${w}`}.webp ${w}w`).join(", ");
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      alt={props.alt}
      srcSet={srcSet}
      src={`${src}.webp`}
      decoding="async"
      loading={priority ? undefined : "lazy"}
      fetchPriority={priority ? "high" : undefined}
    />
  );
}
