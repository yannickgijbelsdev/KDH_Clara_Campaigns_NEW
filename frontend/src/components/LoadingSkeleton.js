/**
 * Grey placeholder shapes shown while content loads, so a page looks like
 * it's filling in rather than spinning. `variant`: list (default), cards, page.
 */
export function Bone({ className = '', style }) {
  return <span className={`block clara-skel ${className}`} style={style} aria-hidden="true" />;
}

function Row({ i }) {
  const w = [62, 48, 70, 54, 66, 44][i % 6];
  return (
    <div className="flex items-center gap-3.5 px-4 py-3">
      <Bone className="w-9 h-9 rounded-full shrink-0" />
      <div className="flex-1 min-w-0 space-y-2">
        <Bone className="h-3 rounded-full" style={{ width: `${w}%` }} />
        <Bone className="h-2.5 rounded-full" style={{ width: `${w - 22}%` }} />
      </div>
      <Bone className="w-16 h-6 rounded-full shrink-0" />
    </div>
  );
}

export default function LoadingSkeleton({ variant = 'list', rows = 4, className = '' }) {
  if (variant === 'cards') {
    return (
      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${className}`} role="status" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="clara-card p-5 space-y-4">
            <div className="flex items-start justify-between">
              <Bone className="w-12 h-12 rounded-2xl" />
              <Bone className="w-14 h-6 rounded-full" />
            </div>
            <Bone className="h-3.5 w-2/3 rounded-full" />
            <Bone className="h-2.5 w-1/2 rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (variant === 'page') {
    return (
      <div className={`space-y-6 ${className}`} role="status" aria-label="Loading">
        <div className="space-y-2.5">
          <Bone className="h-7 w-56 rounded-xl" />
          <Bone className="h-3 w-80 max-w-full rounded-full" />
        </div>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="clara-card px-4 py-4 space-y-3">
              <Bone className="h-2.5 w-20 rounded-full" />
              <Bone className="h-6 w-12 rounded-lg" />
            </div>
          ))}
        </div>
        <div className="clara-card divide-y divide-black/[0.04]">
          {Array.from({ length: rows }).map((_, i) => <Row key={i} i={i} />)}
        </div>
      </div>
    );
  }
  return (
    <div className={`divide-y divide-black/[0.04] w-full ${className}`} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <Row key={i} i={i} />)}
    </div>
  );
}

