export const defaultMenuImage = "/images/customer/chicken-chop.webp";
export const defaultRestaurantImage =
  "/images/customer/restaurant-interior.webp";
export const maxMenuImageLength = 60_000;
export const menuImageTypes = ["image/jpeg", "image/png", "image/webp"];

export async function prepareMenuImage(
  file: File,
  sizes = [640, 480, 380, 300, 240],
) {
  if (!menuImageTypes.includes(file.type) || file.size > 10 * 1024 * 1024)
    throw new Error("Choose a JPG, PNG, or WebP image up to 10 MB.");

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This image could not be opened. Choose another photo.");
  });
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("This browser could not prepare the photo.");

    for (const size of sizes) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.76, 0.66, 0.55]) {
        const image = canvas.toDataURL("image/jpeg", quality);
        if (image.length <= maxMenuImageLength) return image;
      }
    }
    throw new Error(
      "This photo is too large after compression. Choose another photo.",
    );
  } finally {
    bitmap.close();
  }
}
