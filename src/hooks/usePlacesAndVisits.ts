import { useCallback, useEffect, useState } from 'react';
import {
  PLACES_KEY,
  VISITS_KEY,
  loadPlaces,
  loadVisits,
  mergeById,
  requestDurableStorage,
  updatePlaces,
  updateVisits,
  type SavedPlace,
} from '../utils/personalStorage';
import type { Visit } from '../utils/visits';

/** Saved places and visits as React state, kept in step with this device's storage. */
export function usePlacesAndVisits() {
  const [places, setPlaces] = useState<SavedPlace[]>(loadPlaces);
  const [visits, setVisits] = useState<Visit[]>(loadVisits);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.storageArea && e.storageArea !== window.localStorage) return;
      if (e.key === PLACES_KEY || e.key === null) setPlaces(loadPlaces());
      if (e.key === VISITS_KEY || e.key === null) setVisits(loadVisits());
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const changePlaces = useCallback((change: (current: SavedPlace[]) => SavedPlace[]) => {
    const { items, saved } = updatePlaces(change);
    setPlaces(items);
    setSaveFailed(!saved);
    if (saved) requestDurableStorage();
  }, []);

  const changeVisits = useCallback((change: (current: Visit[]) => Visit[]) => {
    const { items, saved } = updateVisits(change);
    setVisits(items);
    setSaveFailed(!saved);
    if (saved) requestDurableStorage();
  }, []);

  const togglePlace = useCallback(
    (place: SavedPlace) =>
      changePlaces((current) =>
        current.some((p) => p.id === place.id)
          ? current.filter((p) => p.id !== place.id)
          : [...current, { id: place.id, name: place.name }]
      ),
    [changePlaces]
  );

  /** Adds or replaces one visit. */
  const saveVisit = useCallback(
    (visit: Visit) =>
      changeVisits((current) =>
        current.some((v) => v.id === visit.id)
          ? current.map((v) => (v.id === visit.id ? visit : v))
          : [...current, visit]
      ),
    [changeVisits]
  );

  const deleteVisit = useCallback(
    (id: string) => changeVisits((current) => current.filter((v) => v.id !== id)),
    [changeVisits]
  );

  const importBackup = useCallback(
    (backup: { places: SavedPlace[]; visits: Visit[] }) => {
      changePlaces((current) => mergeById(current, backup.places));
      changeVisits((current) => mergeById(current, backup.visits));
    },
    [changePlaces, changeVisits]
  );

  return { places, visits, saveFailed, togglePlace, saveVisit, deleteVisit, importBackup };
}
