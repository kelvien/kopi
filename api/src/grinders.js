import { randomUUID } from 'node:crypto';

export const grinderSettingsId = 'settings:grinder';
export const originalGrinder = { id: 'original', name: 'Original grinder' };
export const unknownGrinder = { status: 400, jsonBody: { error: 'Choose a saved grinder profile.' } };

function profilesOf(settings) {
  return settings?.profiles ?? [originalGrinder];
}

export async function readGrinders(repository) {
  const settings = await repository?.read(grinderSettingsId);
  return { profiles: profilesOf(settings), activeGrinderId: settings?.activeGrinderId ?? originalGrinder.id };
}

export async function resolveGrinder(repository, id) {
  const { profiles, activeGrinderId } = await readGrinders(repository);
  return profiles.find((profile) => profile.id === (id === undefined ? activeGrinderId : id));
}

export async function setGrinderProfile(body, repository, creating) {
  const existing = await repository.read(grinderSettingsId);
  const profiles = profilesOf(existing);
  let profile;
  if (creating) {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 60) {
      return { status: 400, jsonBody: { error: 'Enter a grinder name of 1 to 60 characters.' } };
    }
    if (profiles.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
      return { status: 409, jsonBody: { error: 'A grinder profile with this name already exists.' } };
    }
    profile = { id: randomUUID(), name };
  } else {
    profile = profiles.find(({ id }) => id === body?.grinderId);
    if (!profile) return unknownGrinder;
  }
  const updated = {
    id: grinderSettingsId,
    profiles: creating ? [...profiles, profile] : profiles,
    activeGrinderId: profile.id,
  };
  try {
    if (existing) await repository.replace(updated, existing._etag);
    else await repository.create(updated);
  } catch (error) {
    if (error.code !== 409 && error.code !== 412) throw error;
    return { status: 409, jsonBody: { error: 'Grinder profiles changed while saving. Refresh and try again.' } };
  }
  return { status: creating ? 201 : 200, jsonBody: { profiles: updated.profiles, activeGrinderId: profile.id } };
}
