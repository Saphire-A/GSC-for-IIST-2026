// NoLinkBanner.tsx â€” full-width warning when link is lost

interface Props { show: boolean; age_s: number }

export function NoLinkBanner({ show, age_s }: Props) {
  if (!show) return null
  return (
    <div className="bg-danger/10 border border-danger/60 text-danger font-sans text-sm font-semibold
                    flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl animate-pulse">
      <span className="text-base">âš </span>
      <span>NO LINK</span>
      {age_s < 9999 && (
        <span className="font-normal text-xs text-danger/70">
          last packet {age_s.toFixed(0)}s ago â€” showing last values
        </span>
      )}
      <span className="text-base">âš </span>
    </div>
  )
}
