import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { pickTones } from '../lib/images/imageTones';
import { useSteadyLink } from './useSteadyLink';

const SAMPLE_SIZE = 48;

/** The media's own colors. Stays a plain divider when the file cannot be read. */
export const MediaTones: React.FC<{ src?: string }> = ({ src }) => {
  const [tones, setTones] = useState<string[]>([]);
  const link = useSteadyLink(src || '');
  useEffect(() => {
    setTones([]);
    if (!link.url) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SAMPLE_SIZE;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      setTones(pickTones(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data));
    };
    image.onerror = link.replaceFailed;
    image.src = link.url;
    return () => { image.onload = image.onerror = null; };
  }, [link.url]);
  return <div className="pr-detail-tones" aria-hidden="true">
    {tones.map(color => <span key={color} style={{ backgroundColor: color }} />)}
  </div>;
};

/** Long generated prompts stay folded so the facts below remain in reach. */
export const DetailPrompt: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);
  const long = text.length > 420 || text.split('\n').length > 9;
  return <>
    <p className="pr-detail-prompt" data-folded={long && !open || undefined} dir="auto">{text}</p>
    {long && <button type="button" className="pr-detail-copy pr-detail-fold" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {open ? 'Show less' : 'Show more'}<ChevronDown className={`h-4 w-4 ${open ? 'rotate-180' : ''}`} />
    </button>}
  </>;
};
