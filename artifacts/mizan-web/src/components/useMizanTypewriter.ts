import { useEffect, useState } from 'react';

export const mizanAiExamples = [
  'مثلاً: أفكر أشتري لابتوب بـ 300 دينار',
  'مثلاً: أفكر أشتري هاتف بأقساط',
  'مثلاً: صرفت 12 دينار على الغدا',
  'مثلاً: قسط سيارة 85 كل شهر ويخلص بعد 6 شهور',
];

export function useMizanTypewriter(active: boolean) {
  const [text, setText] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setReducedMotion(media.matches);
    updatePreference();
    media.addEventListener('change', updatePreference);
    return () => media.removeEventListener('change', updatePreference);
  }, []);

  useEffect(() => {
    if (!active) {
      setText('');
      return;
    }

    if (reducedMotion) {
      setText(mizanAiExamples[0]);
      return;
    }

    let exampleIndex = 0;
    let characterIndex = 0;
    let erasing = false;
    let timeout: number;

    const tick = () => {
      const example = mizanAiExamples[exampleIndex];
      if (!erasing) {
        characterIndex += 1;
        setText(example.slice(0, characterIndex));
        if (characterIndex >= example.length) {
          erasing = true;
          timeout = window.setTimeout(tick, 2000);
          return;
        }
        timeout = window.setTimeout(tick, 55);
        return;
      }

      characterIndex -= 1;
      setText(example.slice(0, characterIndex));
      if (characterIndex <= 0) {
        exampleIndex = (exampleIndex + 1) % mizanAiExamples.length;
        erasing = false;
        timeout = window.setTimeout(tick, 300);
        return;
      }
      timeout = window.setTimeout(tick, 30);
    };

    timeout = window.setTimeout(tick, 300);
    return () => window.clearTimeout(timeout);
  }, [active, reducedMotion]);

  return { text, reducedMotion };
}
