import { type ParseResult, useDataSources } from "@openuidev/react-lang";
import { useEffect, useRef } from "react";
import { dspEngine } from "../audio/dspEngine";
import { type CompiledGraphSpec, compileRackGraph } from "../audio/graphCompiler";

interface DspStateBridgeProps {
  parseResult: ParseResult | null;
  declaredDefaults: Record<string, unknown>;
  isStreaming: boolean;
  onLiveGraphChange: (
    liveState: Record<string, unknown>,
    compiledGraph: CompiledGraphSpec,
    liveNodeCount: number,
  ) => void;
}

/** Subscribes to OpenUI reactive $variables inside <Renderer.Root> and compiles directly into WebAudio. */
export function DspStateBridge({
  parseResult,
  declaredDefaults,
  isStreaming,
  onLiveGraphChange,
}: DspStateBridgeProps) {
  const sources = useDataSources();
  const callbackRef = useRef(onLiveGraphChange);
  callbackRef.current = onLiveGraphChange;

  useEffect(() => {
    const mergedState: Record<string, unknown> = { ...declaredDefaults };
    if (sources?.state) {
      for (const [k, v] of Object.entries(sources.state)) {
        if (k.startsWith("$") && v !== undefined && v !== null) {
          mergedState[k] = v;
        }
      }
    }

    const compiled = compileRackGraph(parseResult, mergedState);
    dspEngine.syncGraph(compiled, isStreaming);
    callbackRef.current(mergedState, compiled, dspEngine.getInstantiatedNodeCount());
  }, [parseResult, sources, declaredDefaults, isStreaming]);

  return null;
}
