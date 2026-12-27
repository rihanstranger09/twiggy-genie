"use client";

import { Check, ChevronDown, CircleAlert, LoaderCircle, Wrench } from "lucide-react";
import type { ToolCall } from "@/components/types";

function JsonBlock({ label, value, danger = false }: { label: string; value: unknown; danger?: boolean }) {
  return (
    <div className="min-w-0">
      <div className={`mb-1 text-[10px] font-bold uppercase tracking-[0.14em] ${danger ? "text-red-500" : "text-slate-400"}`}>{label}</div>
      <pre className={`scrollbar-thin max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-3 font-mono text-[11px] leading-relaxed ${danger ? "border-red-100 bg-red-50 text-red-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function ToolTrace({ calls }: { calls: ToolCall[] }) {
  if (calls.length === 0) return null;
  return (
    <details className="group mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <summary className="flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">
        <Wrench size={14} className="text-brand-600" />
        <span>Tool trace</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">{calls.length} {calls.length === 1 ? "call" : "calls"}</span>
        <ChevronDown size={14} className="ml-auto transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 p-2.5">
        {calls.map((call) => (
          <details key={call.id} className="group/call overflow-hidden rounded-lg border border-slate-200 bg-white">
            <summary className="flex items-center gap-2 px-3 py-2 text-xs">
              {call.status === "running" ? (
                <LoaderCircle size={14} className="animate-spin text-brand-600" />
              ) : call.status === "error" ? (
                <CircleAlert size={14} className="text-red-500" />
              ) : (
                <Check size={14} className="text-brand-600" />
              )}
              <code className="font-mono font-semibold text-slate-700">{call.tool}</code>
              <span className={`ml-auto text-[10px] ${call.status === "error" ? "text-red-500" : "text-slate-400"}`}>
                {call.status === "running" ? "running" : call.status === "error" ? call.error?.code : "done"}
              </span>
              {call.durationMs !== undefined && <span className="text-[10px] tabular-nums text-slate-400">{call.durationMs}ms</span>}
              <ChevronDown size={12} className="text-slate-400 transition-transform group-open/call:rotate-180" />
            </summary>
            <div className="grid gap-2 border-t border-slate-100 p-2.5 lg:grid-cols-2">
              <JsonBlock label="Input" value={call.args} />
              <JsonBlock label={call.error ? "Error" : "Output"} value={call.error ?? call.output ?? { pending: "Waiting for result…" }} danger={Boolean(call.error)} />
            </div>
          </details>
        ))}
      </div>
    </details>
  );
}
