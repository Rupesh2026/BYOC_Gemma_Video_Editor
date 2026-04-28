interface OllamaGenerateResponse {
  response: string;
}

export type ScriptStyle = 'casual' | 'documentary' | 'energetic' | 'educational';

const SYSTEM_PROMPT = `You are an elite vlog scriptwriter and viral content creator. Your scripts have generated millions of views on YouTube, Instagram Reels, and TikToks. You understand the psychology of what makes people stop scrolling and watch till the end.

Your writing style:
- Opens with a powerful HOOK in the first sentence — something that creates curiosity, shock, or emotion
- Uses the "story arc" structure: Hook → Build tension/curiosity → Reveal/payoff → Call to action
- Writes in the EXACT voice of the creator — natural, authentic, never robotic
- Uses short punchy sentences mixed with longer emotional ones for rhythm
- Adds micro-pauses with "..." or em-dashes for dramatic effect
- Uses sensory language — what you see, smell, feel, hear
- Builds emotional resonance — makes the viewer FEEL something
- Never sounds like an AI, always sounds like a real person talking

You write ONLY the spoken narration. No stage directions, no timestamps, no markdown, no scene labels. Just pure script that sounds amazing when read aloud.`;

export class ScriptService {
  private readonly endpoint = 'http://127.0.0.1:11434/api/generate';
  private readonly model = 'gemma4:e2b';

  async generateScript(options: {
    sceneContext: string;
    style?: ScriptStyle;
    maxWords?: number;
    language?: string;
    languageName?: string;
  }): Promise<string> {
    const { sceneContext, style = 'casual', maxWords = 120 } = options;

    const styleGuide: Record<ScriptStyle, string> = {
      casual:      'like you\'re telling your best friend about the most amazing thing that just happened — raw, real, unfiltered',
      documentary: 'cinematic and reflective — slow-burn storytelling with vivid details that paint a picture',
      energetic:   'explosive energy — every sentence hits harder than the last, like a hype reel for the best moment of your life',
      educational: 'storytelling meets insight — teach through experience, make every fact feel like a revelation',
    };

    const wordGuidance = maxWords
      ? `Target length: ${maxWords} words. This maps to the scene duration — hit close to this so the voiceover fills the scene naturally.`
      : `Write as much as the story needs. Do not cut it short.`;

    const prompt = `${SYSTEM_PROMPT}

---

SCENE: ${sceneContext}

VIBE: ${styleGuide[style]}

${wordGuidance}

Write the narration script now — start directly with the hook, no preamble:`;

    // No hard timeout — let Gemma finish. 10 min safety net only.
    const controller = new AbortController();
    const safety = setTimeout(() => controller.abort(), 600000);

    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          prompt,
          stream: false,
          options: {
            temperature: 0.85,
            top_p: 0.92,
            repeat_penalty: 1.1,
          },
        }),
      });

      if (!res.ok) {
        throw new Error(`Ollama error: ${res.status} ${res.statusText}`);
      }

      const data = await res.json() as OllamaGenerateResponse;
      return this.cleanScript(data.response);
    } catch (e: any) {
      if (e.name === 'AbortError') {
        throw new Error('Gemma timed out after 10 minutes. Try breaking your scene into smaller chunks.');
      }
      throw e;
    } finally {
      clearTimeout(safety);
    }
  }

  private cleanScript(raw: string): string {
    return raw
      .replace(/^["']|["']$/g, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')   // strip bold but keep text
      .replace(/\*(.*?)\*/g, '$1')        // strip italic but keep text
      .replace(/^#+\s+.*$/gm, '')         // strip markdown headers
      .replace(/\[.*?\]/g, '')            // strip bracketed stage directions
      .replace(/\(.*?stage direction.*?\)/gi, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
}
