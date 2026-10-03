// NoLinkBanner.tsx — full-width red warning when link is lost

interface Props {
  show:  boolean
  age_s: number
}

export function NoLinkBanner({ show, age_s }: Props) {
  if (!show) return null
  return (
    <div className="bg-danger/20 border border-danger text-danger font-mono text-sm font-semibold
                    flex items-center justify-center gap-3 py-2 px-4 rounded-lg animate-pulse">
      <span>⚠</span>
      <span>NO LINK</span>
      {age_s < 9999 && (
        <span className="font-normal text-xs opacity-80">
          last packet {age_s.toFixed(0)} s ago — last values shown
        </span>
      )}
      <span>⚠</span>
    </div>
  )
}
