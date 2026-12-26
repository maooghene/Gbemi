import { documentLabels, documentTypes, MAX_DOCUMENT_BYTES, type DocumentType, type DriverApplication } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Field, Form } from '../ui';

const statusText = {
  DRAFT: 'Not sent yet. Save your details, add all three documents, then send.',
  PENDING: 'Waiting for review. You will see the result here.',
  CHANGES_REQUESTED: 'Changes needed.',
  APPROVED: 'Approved. Editing anything sends you back for review.',
  REJECTED: 'Not approved.',
};

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read that file'));
    reader.readAsDataURL(file);
  });

function Upload({ type, app, onSaved }: { type: DocumentType; app: DriverApplication; onSaved: (a: DriverApplication | null) => void }) {
  const [file, setFile] = useState<File>();
  const doc = app.documents.find((d) => d.type === type);
  return (
    <section className="mb-4 rounded-lg border border-stone-300 bg-white p-4">
      <h2 className="font-semibold">{documentLabels[type]}</h2>
      <p className="mb-3 text-sm">{doc ? `Uploaded, ${doc.expired ? 'expired on' : 'valid until'} ${doc.expiresOn}` : 'Not uploaded'}</p>
      {app.status !== 'PENDING' && (
        <Form
          submit={doc ? 'Replace' : 'Upload'}
          action={async (d) => {
            if (!file) throw new Error('Choose a picture');
            if (file.size > MAX_DOCUMENT_BYTES) throw new Error('That picture is larger than 5 MB');
            onSaved(
              await api.driver.upload(type, { mimeType: file.type as 'image/png', base64: await toBase64(file), expiresOn: d.expiresOn! }),
            );
          }}
        >
          <Field label="Picture (JPG or PNG)" type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0])} />
          <Field label="Expiry date" name="expiresOn" type="date" />
        </Form>
      )}
    </section>
  );
}

export function Driver() {
  const [app, setApp] = useState<DriverApplication | null>();
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.driver.get().then(setApp, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-emerald-700 underline" to="/">← Home</Link>
      <h1 className="my-4 text-2xl font-bold">Drive with Gbèmí</h1>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      {app === undefined ? (
        <p>Loading…</p>
      ) : (
        <>
          {app && (
            <p role="status" className="mb-4 rounded-lg bg-stone-200 p-3 text-sm">
              {statusText[app.status]} {app.reviewNote}
            </p>
          )}
          {app?.status !== 'PENDING' && (
            <Form
              submit="Save details"
              action={async (d) =>
                setApp(
                  await api.driver.save({
                    nin: d.nin,
                    plate: d.plate!,
                    vehicleMake: d.vehicleMake!,
                    vehicleModel: d.vehicleModel!,
                    colour: d.colour!,
                    seats: Number(d.seats),
                  }),
                )
              }
            >
              <p className="mb-3 text-sm">The identity check is simulated for now. Do not enter a real NIN.</p>
              <Field label={app?.identityChecked ? 'NIN (already checked, leave empty)' : 'NIN (11 digits)'} name="nin" inputMode="numeric" maxLength={11} required={false} />
              <Field label="Plate number" name="plate" defaultValue={app?.plate} />
              <Field label="Vehicle make" name="vehicleMake" defaultValue={app?.vehicleMake} placeholder="Toyota" />
              <Field label="Vehicle model" name="vehicleModel" defaultValue={app?.vehicleModel} placeholder="Sienna" />
              <Field label="Colour" name="colour" defaultValue={app?.colour} />
              <Field label="Passenger seats" name="seats" type="number" min={1} max={30} defaultValue={app?.seats} />
            </Form>
          )}
          {app && (
            <div className="mt-6">
              {documentTypes.map((type) => (
                <Upload key={type} type={type} app={app} onSaved={setApp} />
              ))}
              {app.status === 'DRAFT' && (
                <Form submit="Send for review" action={async () => setApp(await api.driver.submit())}>
                  {null}
                </Form>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
