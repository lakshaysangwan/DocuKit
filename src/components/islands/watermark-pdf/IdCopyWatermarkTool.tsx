import { useState } from 'react';
import WatermarkPdfTool, { type WatermarkPreset } from './WatermarkPdfTool';
import IdPhotoWatermark from './IdPhotoWatermark';

/**
 * The tool on the ID-copy task pages: Watermark PDF, which here also takes a
 * photo of the ID. A photo opens the photo tool (same watermark, saved as an
 * image); a PDF opens the PDF tool. Removing the photo goes back to the start.
 */
export default function IdCopyWatermarkTool({ preset }: { preset: WatermarkPreset }) {
  const [photo, setPhoto] = useState<File | null>(null);
  if (photo)
    return <IdPhotoWatermark file={photo} preset={preset} onRemove={() => setPhoto(null)} onReplace={setPhoto} />;
  return <WatermarkPdfTool preset={preset} onPhoto={setPhoto} />;
}
