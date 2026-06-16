/**
 * AISettingsPanel — slide-down panel for configuring AI gateway, API key, and model.
 * Persists settings per-user via tRPC → aiSettings DB table.
 * Falls back to platform defaults when fields are empty.
 */
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { X, Loader2, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface Props {
  onClose: () => void;
}

const PRESET_MODELS = [
  { id: "default", label: "Platform default" },
  { id: "gpt-4o", label: "GPT-4o" },
  { id: "gpt-4o-mini", label: "GPT-4o Mini" },
  { id: "gpt-4.1", label: "GPT-4.1" },
  { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
  { id: "claude-opus-4-5", label: "Claude Opus 4.5" },
  { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash" },
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
];

export default function AISettingsPanel({ onClose }: Props) {
  const utils = trpc.useUtils();

  const { data: settings, isLoading } = trpc.aiSettings.get.useQuery();

  const [gatewayUrl, setGatewayUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("default");
  const [customModel, setCustomModel] = useState("");
  const [saved, setSaved] = useState(false);

  // Populate form once settings load
  useEffect(() => {
    if (!settings) return;
    setGatewayUrl(settings.gatewayUrl ?? "");
    setApiKey(settings.apiKey ?? "");
    const m = settings.model ?? "default";
    const isPreset = PRESET_MODELS.some((p) => p.id === m);
    if (isPreset) {
      setModel(m);
    } else {
      setModel("custom");
      setCustomModel(m);
    }
  }, [settings]);

  const saveMutation = trpc.aiSettings.save.useMutation({
    onSuccess: () => {
      utils.aiSettings.get.invalidate();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      toast.success("AI settings saved");
    },
    onError: () => toast.error("Failed to save settings"),
  });

  const handleSave = () => {
    const resolvedModel = model === "custom" ? customModel : model === "default" ? "" : model;
    saveMutation.mutate({
      gatewayUrl: gatewayUrl.trim() || null,
      apiKey: apiKey.trim() || null,
      model: resolvedModel || null,
    });
  };

  return (
    <div
      className="px-5 py-4"
      style={{ background: "var(--color-cream-dark)" }}
    >
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-display font-semibold text-sm text-[var(--color-ink)]">
            AI Configuration
          </h2>
          <p className="text-xs mt-0.5" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
            Override the platform defaults with your own gateway and model. Leave blank to use defaults.
          </p>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--color-cream)] transition-colors text-[var(--color-ink-muted)]"
        >
          <X size={14} />
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs" style={{ fontFamily: "var(--font-sans)", color: "var(--color-ink-faint)" }}>
          <Loader2 size={12} className="animate-spin" /> Loading settings…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          {/* Gateway URL */}
          <div className="md:col-span-1">
            <Label className="text-label mb-1.5 block">Gateway URL</Label>
            <Input
              value={gatewayUrl}
              onChange={(e) => setGatewayUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="text-xs h-8"
              style={{ fontFamily: "var(--font-sans)" }}
            />
          </div>

          {/* API Key */}
          <div className="md:col-span-1">
            <Label className="text-label mb-1.5 block">API Key</Label>
            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-…"
              className="text-xs h-8"
              style={{ fontFamily: "var(--font-sans)" }}
              autoComplete="off"
            />
          </div>

          {/* Model selector */}
          <div className="md:col-span-1">
            <Label className="text-label mb-1.5 block">Model</Label>
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger className="h-8 text-xs" style={{ fontFamily: "var(--font-sans)" }}>
                <SelectValue placeholder="Select model" />
              </SelectTrigger>
              <SelectContent>
                {PRESET_MODELS.map((m) => (
                  <SelectItem key={m.id} value={m.id} className="text-xs">
                    {m.label}
                  </SelectItem>
                ))}
                <SelectItem value="custom" className="text-xs">Custom model ID…</SelectItem>
              </SelectContent>
            </Select>
            {model === "custom" && (
              <Input
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. mistral-large-latest"
                className="text-xs h-8 mt-1.5"
                style={{ fontFamily: "var(--font-sans)" }}
              />
            )}
          </div>

          {/* Save button */}
          <div>
            <Button
              onClick={handleSave}
              disabled={saveMutation.isPending}
              size="sm"
              className="h-8 text-xs w-full"
              style={{
                background: "var(--color-ink)",
                color: "var(--color-cream)",
                fontFamily: "var(--font-sans)",
              }}
            >
              {saveMutation.isPending ? (
                <Loader2 size={12} className="animate-spin mr-1.5" />
              ) : saved ? (
                <CheckCircle2 size={12} className="mr-1.5 text-green-400" />
              ) : null}
              {saved ? "Saved" : "Save settings"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
