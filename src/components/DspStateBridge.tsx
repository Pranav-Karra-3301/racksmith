import { useDataSources, type ParseResult } from "@openuidev/react-lang";
import { useEffect, useRef } from "react";
import { dspEngine } from "../audio/dspEngine";
import { compileRackGraph, type CompiledGraphSpec } from "../audio/graphCompiler";

interface DspStateBridgeProps {
  parseResult: ParseResult | null;
  declaredDefaults: Record<string, unknown>;
  onLiveGraphChange: (
    liveState: Record<string, unknown>,
    compiledGraph: CompiledGraphSpec,
    liveNodeCount: number,
  ) => void;
}

/**
 * Mounted inside `<Renderer.Root>` so it subscribes directly to OpenUI Lang's
 * reactive `$variable` store via `useDataSources()`, compiles the live OpenUI AST
 * into an ordered WebAudio DSP graph, and crossfades/updates WebAudio mid-playback
 * with 0ms playhead interruption!
 */
export function DspStateBridge({
  parseResult,
  declaredDefaults,
  onLiveGraphChange,
}: DspStateBridgeProps) {
  const sources = useDataSources();
  const callbackRef = useRef(onLiveGraphChange);
  callbackRef.current = onLiveGraphChange;

  useEffect(() => {
    const mergedState: Record<string, unknown> = { ...declaredDefaults };
    if (sources?.state) {
      for (const [k, v] of Object.entries(sources.state)) {
        if (v !== undefined && v !== null) {
          mergedState[k] = v;
        }
      }
    }

    const compiled = compileRackGraph(parseResult, mergedState);
    dspEngine.syncGraph(compiled);
    callbackRef.current(mergedState, compiled, dspEngine.getInstantiatedNodeCount());
  }, [parseResult, sources, declaredDefaults]);

  return null;
}
