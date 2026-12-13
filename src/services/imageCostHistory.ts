import { supabase, getCurrentUserId } from './authService';
import { GPT_IMAGE_26_SUNBURST_MODEL } from '../lib/images/openaiImage';
import type { ImageCostSample } from '../lib/images/imageCostPreview';

/** Read only this user's recent Sunburst usage. No estimates are written to billing. */
export const getImageCostHistory = async (): Promise<ImageCostSample[]> => {
  if (!supabase) return [];
  const userId = await getCurrentUserId();
  if (!userId) return [];
  const { data, error } = await supabase.from('generations')
    .select('id, image_model, metadata, reference_images, created_at')
    .eq('user_id', userId).eq('image_model', GPT_IMAGE_26_SUNBURST_MODEL)
    .order('created_at', { ascending: false }).limit(100);
  if (error) return [];
  return (data || []).map(row => ({
    id: row.id, imageModel: row.image_model, createdAt: Date.parse(row.created_at),
    generationProvider: row.metadata?.generationProvider,
    generationCost: row.metadata?.generationCost,
    openaiImageOptions: row.metadata?.openaiImageOptions,
    imageRequestedSize: row.metadata?.imageRequestedSize,
    imageOutputSize: row.metadata?.imageOutputSize,
    imageGenerationReferenceIds: row.metadata?.imageGenerationReferenceIds,
    referenceImages: row.reference_images,
    openaiUsage: row.metadata?.openaiUsage,
  }));
};
