import { describe, expect, it } from 'vitest';
import { parseExploreCommand } from '../src/flow/commands';

describe('Draw It Back: natural requests', () => {
  it.each([
    'let me draw it', 'let me draw', 'I want to draw it', 'can I draw it', 'Can I draw it?', 'draw it', 'draw this',
    'draw the shape', 'draw the triangle', 'draw it again', 'try drawing it', 'redraw it', 'please draw it',
    'draw it bag', 'draw it pack', 'drew it back', 'draw back', 'draw it back',
    'let me draw the triangle', 'I want to draw the triangle', 'can I draw the triangle', 'let me draw this',
    'let me draw it again', 'draw the diagram', 'मुझे बनाना है', 'चित्र बनाओ', 'ચિત્ર દોરો', 'મને ત્રિકોણ દોરવા દો',
    'मुझे बनाने दो', 'मैं इसे बनाना चाहता हूँ', 'क्या मैं इसे बना सकती हूं?', 'त्रिभुज बनाओ', 'फिर से बनाओ', 'फिर से बनाएँ', 'क्या मैं बना सकता हूँ',
    'મને દોરવા દો', 'મારે આ દોરવું છે', 'શું હું આ દોરી શકું?', 'ત્રિકોણ દોરો', 'ફરીથી દોરો', 'દોરવા દો',
  ])('starts drawing: %s', (phrase) => {
    expect(parseExploreCommand(phrase).type).toBe('draw_back');
  });

  it.each([
    'how do I draw a perpendicular', 'what does this drawing show', 'why is the line drawn here',
    'how do I draw it', 'how can I draw the triangle', 'should I draw the diagram', 'can you explain how to draw the triangle', 'who drew this',
    'लंब कैसे बनाते हैं', 'यह रेखा यहाँ क्यों बनी है', 'इस चित्र में क्या दिखाया है',
    'લંબ કેવી રીતે દોરવો', 'આ રેખા અહીં કેમ દોરી છે', 'આ આકૃતિ શું બતાવે છે',
  ])('goes to Ask: %s', (phrase) => {
    expect(parseExploreCommand(phrase).type).not.toMatch(/^draw/);
  });
});
