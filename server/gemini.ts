import { GoogleGenAI } from '@google/genai';

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export interface GeneratedPlaylistDraft {
  name: string;
  description: string;
  queries: Array<{ artist: string; title: string }>;
}

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

export async function generatePlaylistDraft(prompt: string): Promise<GeneratedPlaylistDraft> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Eres un curador editorial experto en música para una plataforma estilo Apple Music. Genera un título editorial atractivo en español (máx 45 caracteres), una descripción concisa y evocadora en español (máx 140 caracteres), y exactamente 14 canciones reales y verificables de estudio que encajen perfectamente con el estado de ánimo o escena solicitada. No inventes canciones falsas.',
    input: `Crea una playlist para: ${prompt}`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Título editorial de la playlist en español' },
          description: { type: 'string', description: 'Descripción editorial corta en español' },
          queries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                artist: { type: 'string' },
                title: { type: 'string' },
              },
              required: ['artist', 'title'],
            },
          },
        },
        required: ['name', 'description', 'queries'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('No se recibió respuesta editorial de Gemini.');
  }
  const parsed = JSON.parse(rawText) as Partial<GeneratedPlaylistDraft>;
  if (!parsed.name || !Array.isArray(parsed.queries) || parsed.queries.length === 0) {
    throw new Error('El formato de la playlist generada es inválido.');
  }

  return {
    name: String(parsed.name).slice(0, 60),
    description: String(parsed.description ?? '').slice(0, 180),
    queries: parsed.queries
      .filter((q) => q && typeof q.artist === 'string' && typeof q.title === 'string')
      .slice(0, 16),
  };
}
