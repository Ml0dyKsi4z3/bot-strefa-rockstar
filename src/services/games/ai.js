import { config } from '../../config.js';
import { createLogger } from '../../logger.js';

const log = createLogger('games:ai');

export function isAiConfigured() {
  return Boolean(config.ai.apiKey && config.ai.apiUrl && config.ai.model);
}

/**
 * Ocena skojarzenia przez zewnętrzne API zgodne z OpenAI Chat Completions.
 * Brak konfiguracji lub błąd API zwraca related=null — gracz NIE jest karany.
 */
export async function assessRelation(previousWord, candidateWord) {
  if (!isAiConfigured()) return { related: null, confidence: 0, reason: 'not_configured' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
  try {
    const response = await fetch(config.ai.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.ai.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Jesteś sędzią polskiej gry w skojarzenia. Oceń, czy drugie słowo ma sensowne, bezpośrednie skojarzenie z pierwszym (także potoczne, kulturowe, muzyczne lub żartobliwe). Odpowiedz wyłącznie JSON: {"related": true|false, "confidence": 0.0-1.0, "reason": "krótko po polsku"}. confidence to pewność TWOJEJ oceny. Przy niepewności ustaw confidence poniżej 0.7.',
          },
          { role: 'user', content: `Poprzednie słowo: ${previousWord}\nSkojarzenie gracza: ${candidateWord}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      return { related: null, confidence: 0, reason: `http_${response.status}` };
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return { related: null, confidence: 0, reason: 'empty_response' };
    let parsed;
    try {
      parsed = JSON.parse(String(content).replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      return { related: null, confidence: 0, reason: 'invalid_json' };
    }
    if (typeof parsed.related !== 'boolean') return { related: null, confidence: 0, reason: 'invalid_shape' };
    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));
    return {
      related: parsed.related,
      confidence,
      reason: String(parsed.reason || '').slice(0, 200),
    };
  } catch (error) {
    log.warn('Ocena AI niedostępna — odpowiedź zostanie przyjęta', { error: error.message });
    return { related: null, confidence: 0, reason: error.name === 'AbortError' ? 'timeout' : 'network_error' };
  } finally {
    clearTimeout(timeout);
  }
}
