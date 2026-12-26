import { Mic } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

interface SpeechRecognitionResultLike {
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

interface VoiceAskButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

export function VoiceAskButton({
  onTranscript,
  disabled = false
}: VoiceAskButtonProps) {
  const Ctor = getSpeechRecognitionCtor();
  const [listening, setListening] = useState(false);

  // Hidden completely when Web Speech API is unsupported
  if (!Ctor) return null;

  const handleListen = () => {
    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);

    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) onTranscript(transcript);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <Button
      type="button"
      variant={listening ? "secondary" : "outline"}
      size="icon"
      disabled={disabled || listening}
      aria-label={listening ? "Listening for question" : "Ask by voice"}
      onClick={handleListen}
    >
      <Mic className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}
