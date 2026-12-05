type CardKeyEvent = Pick<KeyboardEvent, 'key' | 'target' | 'currentTarget' | 'repeat' | 'shiftKey' | 'preventDefault'>;

export const handleCardActivationKey = (event: CardKeyEvent, activate: (shiftKey: boolean) => void) => {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;

  // A held Space must stay consumed without toggling the selection again.
  event.preventDefault();
  if (!event.repeat) activate(event.shiftKey);
};

// The position tells cards with the same prompt apart, for example several variants of one idea.
export const galleryCardLabel = (mediaType: string | undefined, prompt: string | undefined, isSelectionMode: boolean, isSelected: boolean, position: number, total: number) => {
  const kind = mediaType === 'video' ? 'video' : 'image';
  const action = isSelectionMode ? (isSelected ? `Deselect ${kind}` : `Select ${kind}`) : `Open ${kind}`;
  return `${action} ${position} of ${total}: ${(prompt || '').slice(0, 80)}`;
};
