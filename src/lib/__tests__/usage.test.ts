import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gameCompletedUsage,
  gameStartedUsage,
  isUsageEvent,
  parseUsageEvent,
  setUsageChoice,
  reportUsage,
  usageDataPoint,
  type UsageEvent,
} from '../usage';
import { makeMove, initializeGame } from '../game-logic';

const startedEvent = {
  event: 'game_started',
  mode: 'human-vs-ai',
  difficulty: 'standard',
  player1: 'human',
  player2: 'ml',
  startedBy: 'player1',
} satisfies UsageEvent;

describe('usage reporting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('accepts only the supported product events', () => {
    expect(isUsageEvent(startedEvent)).toBe(true);
    expect(isUsageEvent({ ...startedEvent, difficulty: 'impossible' })).toBe(false);
    expect(isUsageEvent({ ...startedEvent, player1: 'search' })).toBe(false);
  });

  it('accepts only an exact usage payload', () => {
    expect(parseUsageEvent(startedEvent)).toEqual(startedEvent);
    expect(parseUsageEvent({ ...startedEvent, user: 'someone' })).toBeNull();
    expect(parseUsageEvent({ event: 'page_view' })).toBeNull();
    expect(parseUsageEvent(null)).toBeNull();
  });

  it('builds the shared Antenna Analytics Engine contract', () => {
    const completedEvent = {
      ...startedEvent,
      event: 'game_completed',
      result: 'player1',
      moves: 15,
    } satisfies UsageEvent;
    expect(parseUsageEvent({ ...completedEvent, deviceId: crypto.randomUUID() })).toBeNull();
    expect(usageDataPoint(completedEvent)).toEqual({
      indexes: ['rowspire'],
      blobs: [
        'game_completed',
        'human-vs-ai',
        'standard',
        'human',
        'ml',
        'player1',
        'player1',
        '',
        '',
        '3',
      ],
      doubles: [1, 15],
    });
  });

  it('derives participants, result, starter, and move count from game state', () => {
    const context = {
      gameMode: 'ai-vs-ai' as const,
      difficulty: 'expert' as const,
      player1AI: 'search' as const,
      player2AI: 'ml' as const,
    };
    let game = initializeGame(() => 0);
    for (const column of [0, 6, 1, 6, 2, 5, 3]) game = makeMove(game, column);

    expect(gameStartedUsage(context, 'player1')).toMatchObject({
      player1: 'search',
      player2: 'ml',
      startedBy: 'player1',
    });
    expect(gameCompletedUsage(context, game)).toMatchObject({
      result: 'player1',
      moves: 7,
      startedBy: 'player1',
    });
  });

  it('sends no identifiers and respects privacy settings and opt-out', () => {
    const event = startedEvent;
    const fetchMock = vi.fn().mockResolvedValue(new Response());
    const preferences = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => preferences.get(key) ?? null,
      setItem: (key: string, value: string) => preferences.set(key, value),
      removeItem: (key: string) => preferences.delete(key),
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0' });
      reportUsage(event);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/usage',
        expect.objectContaining({
          credentials: 'omit',
          body: JSON.stringify(event),
          keepalive: true,
        }),
      );
      setUsageChoice(false);
      reportUsage(event);
      setUsageChoice(true);
      vi.stubGlobal('navigator', { globalPrivacyControl: true });
      reportUsage(event);
      vi.stubGlobal('navigator', { doNotTrack: '1' });
      reportUsage(event);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
