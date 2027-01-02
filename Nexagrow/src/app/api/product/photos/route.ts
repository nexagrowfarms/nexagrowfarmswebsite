import { requireAdmin } from '@/lib/adminAuth';
import cloudinary from '@/lib/cloudinary';
import { maxProductPhotoBytes, productPhotoTypes } from '@/lib/productGallery';

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;
  if (Number(request.headers.get('content-length')) > maxProductPhotoBytes + 16_384) {
    return Response.json({ message: 'Choose a photo smaller than 4 MB.' }, { status: 413 });
  }

  const data = await request.formData().catch(() => null);
  const file = data?.get('photo');
  if (!(file instanceof File) || !productPhotoTypes.includes(file.type) || !file.size || file.size > maxProductPhotoBytes) {
    return Response.json({ message: 'Choose a JPEG, PNG, WebP or AVIF photo up to 4 MB.' }, { status: 400 });
  }

  try {
    const encoded = Buffer.from(await file.arrayBuffer()).toString('base64');
    const photo = await cloudinary.uploader.upload('data:' + file.type + ';base64,' + encoded, {
      folder: 'products',
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
    });
    return Response.json({ url: photo.secure_url }, { status: 201 });
  } catch {
    return Response.json({ message: 'Could not upload this photo. Please retry.' }, { status: 502 });
  }
}
