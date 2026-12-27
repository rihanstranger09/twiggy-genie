import { Sprout } from "lucide-react";

export function Logo({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  return (
    <div className="flex items-center gap-2.5" aria-label="Twiggy Genie">
      <div className={`grid h-10 w-10 place-items-center rounded-[14px] shadow-sm ${inverse ? "bg-white/15 text-emerald-200" : "bg-brand-500 text-white"}`}>
        <Sprout size={23} strokeWidth={2.4} />
      </div>
      {!compact && (
        <div className="flex items-baseline gap-2">
          <span className={`text-[22px] font-extrabold tracking-[-0.04em] ${inverse ? "text-white" : "text-[#14351f]"}`}>twiggy</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.16em] ${inverse ? "bg-white/10 text-emerald-100" : "bg-brand-100 text-brand-800"}`}>genie</span>
        </div>
      )}
    </div>
  );
}
