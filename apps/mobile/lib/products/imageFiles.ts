import {
  type FetchLike,
  PRODUCT_IMAGE_SIZE,
  type SupabaseConfig,
  fetchBusinessId,
  imageDownloadUrl,
  imageNameFor,
  imageObjectPath,
  imageUploadUrl,
  imagesToDownload,
  isImageName,
  storageHeaders,
  uploadSucceeded,
} from "@sammys/sync";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { Db } from "../db/port";
import { markUploadFailed, markUploaded, pendingUploads, usedImageNames } from "./productImage";

/**
 * Product picture files on this phone (ADR-021). Pictures live in the app's own
 * documents folder as `<uuid>.jpg`; a name is never reused, so a file never changes
 * once written and needs no cache busting.
 */

const IMAGE_DIR = `${FileSystem.documentDirectory ?? ""}product-images/`;

export function localImageUri(imageName: string): string {
  if (!isImageName(imageName)) throw new Error("Not a picture name");
  return IMAGE_DIR + imageName;
}

async function ensureDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(IMAGE_DIR);
  if (!info.exists) await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
}

/** The picture names already on this phone. */
export async function localImageNames(): Promise<Set<string>> {
  await ensureDir();
  const names = await FileSystem.readDirectoryAsync(IMAGE_DIR);
  return new Set(names.filter(isImageName));
}

export type PhotoSource = "camera" | "library";

export class PhotoPermissionError extends Error {}

/**
 * Lets the user take or choose a photo, crops it square and shrinks it to a small
 * JPEG in the pictures folder. Returns the new picture name, or null if they
 * cancelled.
 */
export async function captureProductImage(
  source: PhotoSource,
  newId: () => string,
): Promise<string | null> {
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new PhotoPermissionError(
      source === "camera"
        ? "The app needs camera access to take a photo. You can allow it in the phone's Settings."
        : "The app needs access to your photos. You can allow it in the phone's Settings.",
    );
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  };
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;

  const rendered = await ImageManipulator.manipulate(asset.uri)
    .resize({ width: PRODUCT_IMAGE_SIZE, height: PRODUCT_IMAGE_SIZE })
    .renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });

  await ensureDir();
  const name = imageNameFor(newId());
  await FileSystem.moveAsync({ from: saved.uri, to: localImageUri(name) });
  return name;
}

export interface TransferResult {
  readonly uploaded: number;
  readonly downloaded: number;
}

/**
 * Uploads pictures taken here and downloads pictures other devices added. Runs
 * after each sync; any failure just waits for the next one (offline is normal).
 */
export async function transferImages(
  db: Db,
  config: SupabaseConfig,
  fetchFn: FetchLike,
  accessToken: string,
): Promise<TransferResult> {
  const uploads = await pendingUploads(db);
  const have = await localImageNames();
  const wanted = imagesToDownload(await usedImageNames(db), have);
  if (uploads.length === 0 && wanted.length === 0) return { uploaded: 0, downloaded: 0 };

  const businessId = await fetchBusinessId(config, fetchFn, accessToken);
  const headers = storageHeaders(config, accessToken);

  let uploaded = 0;
  for (const { imageName } of uploads) {
    // A picture whose file is gone can never upload; stop trying.
    if (!have.has(imageName)) {
      await markUploaded(db, imageName);
      continue;
    }
    try {
      const result = await FileSystem.uploadAsync(
        imageUploadUrl(config, imageObjectPath(businessId, imageName)),
        localImageUri(imageName),
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: { ...headers, "Content-Type": "image/jpeg" },
        },
      );
      if (uploadSucceeded(result.status, result.body)) {
        await markUploaded(db, imageName);
        uploaded += 1;
      } else {
        await markUploadFailed(db, imageName, `Upload refused (${result.status})`);
      }
    } catch (error) {
      await markUploadFailed(db, imageName, error instanceof Error ? error.message : String(error));
      break; // Probably offline: try the rest next time.
    }
  }

  let downloaded = 0;
  for (const imageName of wanted) {
    const target = localImageUri(imageName);
    const partial = `${target}.part`;
    try {
      const result = await FileSystem.downloadAsync(
        imageDownloadUrl(config, imageObjectPath(businessId, imageName)),
        partial,
        { headers },
      );
      if (result.status === 200) {
        await FileSystem.moveAsync({ from: partial, to: target });
        downloaded += 1;
      } else {
        await FileSystem.deleteAsync(partial, { idempotent: true });
      }
    } catch {
      await FileSystem.deleteAsync(partial, { idempotent: true }).catch(() => undefined);
      break;
    }
  }
  return { uploaded, downloaded };
}
