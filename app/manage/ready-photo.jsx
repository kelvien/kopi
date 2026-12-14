'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Group, Image, Modal, NumberInput, Slider, Stack, Text } from '@mantine/core';
import { photoUrl } from '../api-client';
import { shotScoreLabel, shotScoreResult } from './grind-size';

const coffeeBrown = '#795332';
const maxSide = 1600;
// The API accepts up to 1,000,000 bytes.
const maxBytes = 900_000;

export const shotResultLabels = { good: 'Good shot', 'too-fast': 'Too fast', 'too-slow': 'Too slow' };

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

// Without onReady, this only saves a photo and leaves the order's status alone.
export default function ReadyPhotoDialog({ order, onClose, onUpload, onReady, grindSize, canFinalize, saveError = '' }) {
  const cameraInput = useRef(null);
  const uploadInput = useRef(null);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [finalize, setFinalize] = useState(false);
  const [shotScore, setShotScore] = useState(null);
  const [shotSeconds, setShotSeconds] = useState('');

  useEffect(() => {
    setPhoto(null);
    setError('');
  }, [order?.id]);

  useEffect(() => {
    setFinalize(false);
    setShotScore(null);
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
          canFinalize && finalize,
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

  const existing = !photo && order?.photoId ? photoUrl(order.photoId) : '';
  const shown = preview || existing;

  return (
    <Modal opened={!!order} onClose={busy ? () => {} : onClose} title={onReady ? 'Mark coffee ready' : 'Snap the coffee'} centered>
      <Stack gap="sm">
        <Text size="sm">
          You can add a photo of {order?.name ? `${order.name}'s` : 'this'} coffee{onReady ? ' before marking it ready.' : ' without changing the order status.'}
        </Text>
        {grindSize != null && (
          <Stack gap={4}>
            <Text size="sm">Marking Ready records the grind in history, even without a shot rating.</Text>
            <Stack gap={4}>
              <Text size="sm" fw={500}>Shot quality for grind {grindSize}{order?.grinder ? ` on ${order.grinder.name}` : ''} (optional)</Text>
              <Text size="sm" c="dimmed">
                Choose how far the shot is from Good. Each step from the middle recommends that many grind steps.
              </Text>
              <Group justify="space-between" wrap="nowrap">
                <Text size="xs" c="dimmed">-5 Much too fast</Text>
                <Text size="xs" fw={600}>{shotScore === null ? 'Not rated' : shotScoreLabel(shotScore)}</Text>
                <Text size="xs" c="dimmed">+5 Much too slow</Text>
              </Group>
              <Slider
                min={-5}
                max={5}
                step={1}
                value={shotScore ?? 0}
                marks={Array.from({ length: 11 }, (_, index) => ({ value: index - 5 }))}
                thumbLabel="Shot quality"
                thumbValueText={(value) => shotScore === null ? 'Not rated' : shotScoreLabel(value)}
                disabled={busy}
                onPointerDown={() => setShotScore((current) => current ?? 0)}
                onKeyDown={(event) => {
                  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
                    setShotScore((current) => current ?? 0);
                  }
                }}
                onChange={setShotScore}
              />
              {shotScore !== null && (
                <Button
                  type="button"
                  size="compact-xs"
                  variant="subtle"
                  color={coffeeBrown}
                  disabled={busy}
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setShotScore(null)}
                >
                  Clear rating
                </Button>
              )}
              {shotScore !== null && shotScore !== 0 && (
                <Text size="sm" c="dimmed">
                  Suggested adjustment: {Math.abs(shotScore)} step{Math.abs(shotScore) === 1 ? '' : 's'}{' '}
                  {shotScoreResult(shotScore) === 'too-fast' ? 'finer' : 'coarser'}.
                </Text>
              )}
            </Stack>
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
        {canFinalize && (
          <Checkbox
            label="Use this grind for future orders with this bean or blend"
            description="Update the initial size for the grinder used on this order. A good shot from history still takes priority."
            checked={finalize}
            disabled={busy}
            onChange={(event) => setFinalize(event.currentTarget.checked)}
          />
        )}
        {shown && <Image src={shown} alt="Photo of the finished coffee" radius="md" mah={360} fit="contain" />}
        {(error || saveError) && <Alert color="red" role="alert">{error || saveError}</Alert>}
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={choose} />
        <input ref={uploadInput} type="file" accept="image/*" hidden onChange={choose} />
        <Group grow>
          <Button variant="light" color={coffeeBrown} disabled={busy} onClick={() => cameraInput.current?.click()}>
            {shown ? 'Retake photo' : 'Take photo'}
          </Button>
          <Button variant="light" color={coffeeBrown} disabled={busy} onClick={() => uploadInput.current?.click()}>
            Upload photo
          </Button>
        </Group>
        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" color="gray" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button color={coffeeBrown} loading={busy} disabled={!onReady && !photo} onClick={save}>
            {onReady
              ? canFinalize && finalize ? 'Finalize grind & mark ready' : photo ? 'Save photo & mark ready' : shown ? 'Keep photo & mark ready' : 'Mark ready without photo'
              : 'Save photo'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
