export const BACKGROUND_REMOVAL_MODEL = 'background-removal';
export const BACKGROUND_REMOVAL_ENDPOINT = 'fal-ai/birefnet/v2';
export const BACKGROUND_REMOVAL_QUEUE_APP = 'fal-ai/birefnet';
export const BACKGROUND_REMOVAL_USAGE_MODEL = 'birefnet-v2';

export const isBackgroundRemovalEndpoint = (endpoint: unknown): endpoint is string =>
  endpoint === BACKGROUND_REMOVAL_ENDPOINT;
