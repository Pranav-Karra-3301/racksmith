import { type ParseResult, useDataSources } from "@openuidev/react-lang";
import { useEffect, useRef } from "react";
import { dspEngine } from "../audio/dspEngine";
import { type CompiledGraphSpec, compileRackGraph } from "../audio/graphCompiler";

interface DspStateBridgeProps {
  parseResult: ParseResult | null;
  declaredDefaults: Record<string, unknown>;
  stateOverrides?: Record<string, unknown>;
  isStreaming: boolean;
  onLiveGraphChange: (
    liveState: Record<string, unknown>,
    compiledGraph: CompiledGraphSpec,
    liveNodeCount: number,
  ) => void;
}

function shallowEqualRecord(
  a: Record<string, unknown> | null,
  b: Record<string, unknown>,
): boolean {
  if (!a) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

/** Subscribes to OpenUI reactive $variables inside <Renderer.Root> and compiles directly into WebAudio. */
export function DspStateBridge({
  parseResult,
  declaredDefaults,
  stateOverrides,
  isStreaming,
  onLiveGraphChange,
}: DspStateBridgeProps) {
  const sources = useDataSources();
  const callbackRef = useRef(onLiveGraphChange);
  callbackRef.current = onLiveGraphChange;
  const lastAppliedRef = useRef<{
    parseResult: ParseResult | null;
    isStreaming: boolean;
    state: Record<string, unknown> | null;
  }>({ parseResult: null, isStreaming: false, state: null });

  useEffect(() => {
    const mergedState: Record<string, unknown> = { ...declaredDefaults };
    // Modules emitted with a literal boolean have no OpenUI $variable to subscribe to.
    for (const [key, value] of Object.entries(stateOverrides ?? {})) {
      if (key.startsWith("$bypass_") && typeof value === "boolean") mergedState[key] = value;
    }
    if (sources?.state) {
      for (const [k, v] of Object.entries(sources.state)) {
        if (k.startsWith("$") && v !== undefined && v !== null) {
          mergedState[k] = v;
        }
      }
    }

    const prev = lastAppliedRef.current;
    if (
      prev.parseResult === parseResult &&
      prev.isStreaming === isStreaming &&
      shallowEqualRecord(prev.state, mergedState)
    ) {
      return;
    }
    lastAppliedRef.current = { parseResult, isStreaming, state: mergedState };

    const compiled = compileRackGraph(parseResult, mergedState);
    dspEngine.syncGraph(compiled, isStreaming);
    callbackRef.current(mergedState, compiled, dspEngine.getInstantiatedNodeCount());
  }, [parseResult, sources, declaredDefaults, isStreaming, stateOverrides]);

  return null;
}
