import { MAX_DOCUMENT_BYTES, type DocumentUploadInput } from '@gbemi/validation';
import { HttpError } from './errors';

/** Today's date in Nigeria, as YYYY-MM-DD. A document is valid through its expiry day. */
export const today = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
export const day = (date: Date) => date.toISOString().slice(0, 10);

const looksLike = (data: Buffer, mimeType: string) =>
  mimeType === 'image/png'
    ? data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    : data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;

export function readPicture(input: DocumentUploadInput) {
  const data = Buffer.from(input.base64, 'base64');
  if (data.length > MAX_DOCUMENT_BYTES) throw new HttpError(413, 'That picture is larger than 5 MB');
  if (!looksLike(data, input.mimeType)) throw new HttpError(400, 'That file is not a JPG or PNG picture');
  if (input.expiresOn < today()) throw new HttpError(400, 'That document has expired');
  return data;
}
