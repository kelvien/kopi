'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Group, Image, Modal, NumberInput, Stack, Text } from '@mantine/core';
import { photoUrl } from '../api-client';
import ShotRatingInput from './shot-rating-input';

const coffeeBrown = '#795332';
const maxSide = 1600;
// The API accepts up to 1,000,000 bytes.
const maxBytes = 900_000;

// Resizes any image the browser can show (including iPhone HEIC photos) to a JPEG small enough to upload.
async function toJpeg(file) {
  const source = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.75, 0.6, 0.45]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= maxBytes) return blob;
    }
    throw new Error('That photo is too large. Try another one.');
  } catch (error) {
    if (error.message.startsWith('That photo')) throw error;
    throw new Error('That file could not be read as a photo.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

// Without onReady, this views or saves a photo without changing the order's status.
export default function ReadyPhotoDialog({ order, onClose, onUpload, onReady, grindSize, saveError = '' }) {
  const cameraInput = useRef(null);
  const uploadInput = useRef(null);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [imageLoad, setImageLoad] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shotScore, setShotScore] = useState(0);
  const [shotSeconds, setShotSeconds] = useState('');

  useEffect(() => {
    setPhoto(null);
    setImageLoad(null);
    setError('');
  }, [order?.id]);

  useEffect(() => {
    setShotScore(0);
    setShotSeconds('');
  }, [order?.id, order?.grinder?.id, grindSize]);

  useEffect(() => {
    if (!photo) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function choose(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      setPhoto(await toJpeg(file));
    } catch (chooseError) {
      setError(chooseError.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      if (photo && !(await onUpload(photo))) return;
      setPhoto(null);
      if (onReady) {
        await onReady(
          grindSize != null ? shotScore ?? undefined : undefined,
          grindSize != null && typeof shotSeconds === 'number' ? shotSeconds : undefined,
        );
      } else onClose();
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy(false);
    }
  }

  async function markReadyWithoutPhoto() {
    setBusy(true);
    setError('');
    try {
      await onReady(
        grindSize != null ? shotScore ?? undefined : undefined,
        grindSize != null && typeof shotSeconds === 'number' ? shotSeconds : undefined,
      );
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  function markReadyWithPhoto() {
    if (!photo && !order?.photoId) {
      cameraInput.current?.click();
      return;
    }
    save();
  }

  const existing = !photo && order?.photoId ? photoUrl(order.photoId) : '';
  const shown = preview || existing;
  const imageStatus = imageLoad?.src === shown ? imageLoad.status : 'loading';
  const viewing = !onReady && order?.photoId && !photo;
  const title = onReady ? 'Mark coffee ready' : order?.photoId ? 'Order photo' : 'Add order photo';

  return (
    <Modal opened={!!order} onClose={busy ? () => {} : onClose} title={title} centered>
      <Stack gap="sm">
        {grindSize != null && (
          <Stack gap={4}>
            <ShotRatingInput
              value={shotScore}
              setValue={setShotScore}
              disabled={busy}
              title={`Shot quality for grind ${grindSize}${order?.grinder ? ` on ${order.grinder.name}` : ''}`}
              clearable
            />
            <NumberInput
              label="Shot time in seconds (optional)"
              description="Timing each shot lets grind history suggest how many steps to adjust."
              value={shotSeconds}
              onChange={setShotSeconds}
              min={1}
              max={600}
              decimalScale={1}
              allowNegative={false}
              suffix="s"
              disabled={busy}
              style={{ maxWidth: 240 }}
            />
          </Stack>
        )}
        {shown && (
          <>
            <Image
              key={shown}
              src={shown}
              alt="Photo of the finished coffee"
              radius="md"
              mah={360}
              fit="contain"
              style={{ display: imageStatus === 'loaded' ? undefined : 'none' }}
              onLoad={() => setImageLoad({ src: shown, status: 'loaded' })}
              onError={() => setImageLoad({ src: shown, status: 'error' })}
            />
            {imageStatus === 'loading' && <Text size="sm" c="dimmed" role="status">Loading photo...</Text>}
            {imageStatus === 'error' && <Alert color="red" role="alert">Could not load the order photo.</Alert>}
          </>
        )}
        {(error || saveError) && <Alert color="red" role="alert">{error || saveError}</Alert>}
        {onUpload && (
          <>
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={choose} />
            {!onReady && (
              <>
                <input ref={uploadInput} type="file" accept="image/*" hidden onChange={choose} />
                <Group grow>
                  <Button variant="light" color={coffeeBrown} disabled={busy} onClick={() => cameraInput.current?.click()}>
                    {shown ? 'Retake photo' : 'Take photo'}
                  </Button>
                  <Button variant="light" color={coffeeBrown} disabled={busy} onClick={() => uploadInput.current?.click()}>
                    {order?.photoId ? 'Upload replacement' : 'Upload photo'}
                  </Button>
                </Group>
              </>
            )}
          </>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" color="gray" disabled={busy} onClick={onClose}>{viewing ? 'Close' : 'Cancel'}</Button>
          {onReady ? (
            <>
              <Button variant="light" color={coffeeBrown} loading={busy} onClick={markReadyWithoutPhoto}>
                Mark ready without a photo
              </Button>
              <Button color={coffeeBrown} loading={busy} disabled={!onUpload} onClick={markReadyWithPhoto}>
                Mark ready with a photo
              </Button>
            </>
          ) : !viewing && (
            <Button color={coffeeBrown} loading={busy} disabled={!onReady && !photo} onClick={save}>
              Save photo
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
