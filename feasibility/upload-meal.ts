// Test 1(c) : envoyer une photo sur Cloudinary en livraison authentifiée,
// puis demander à la routine de la télécharger et de la décrire.
// Usage : pnpm upload-meal <chemin/vers/photo.jpg> [--no-fire]
import cloudinaryPkg from "cloudinary";
import { fireRoutine } from "@hapaxio/shared/routines";

const cloudinary = cloudinaryPkg.v2;
const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error("Usage : pnpm upload-meal <photo.jpg> [--no-fire]");
  process.exit(1);
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

// type "authenticated" : pas de lien public devinable, seul une URL signée donne accès.
const uploaded = await cloudinary.uploader.upload(file, {
  folder: "hapaxio/feasibility",
  type: "authenticated",
  resource_type: "image",
});

const signedUrl = cloudinary.url(uploaded.public_id, {
  type: "authenticated",
  sign_url: true,
  secure: true,
  version: uploaded.version,
  format: uploaded.format,
});
console.log("Photo envoyée :", uploaded.public_id);
console.log("URL signée    :", signedUrl);

if (flag !== "--no-fire") {
  const res = await fireRoutine(
    "test",
    `Test 1(c) : télécharge cette image, décris le repas en une phrase et insère une ligne check='1c' dans feasibility_checks avec la description. Image : ${signedUrl}`,
  );
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}
