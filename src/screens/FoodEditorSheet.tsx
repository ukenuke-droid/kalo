// Foods tab: create or edit a saved food. Archive (soft delete) hands the food back to the screen,
// which archives it and offers Undo. An archived food shows Restore instead.
import { useRef } from 'preact/hooks';
import { BottomSheet } from '../components/BottomSheet';
import type { Food } from '../db/model';
import { createFood, updateFood } from '../db/repo';
import { FoodForm } from './FoodForm';

/** What the editor is showing: a new food (optionally prefilled) or an existing one. */
export type FoodEditorTarget =
  { kind: 'new'; id: number; name?: string } | { kind: 'edit'; food: Food };

interface FoodEditorSheetProps {
  /** null = closed. */
  target: FoodEditorTarget | null;
  onClose: () => void;
  onArchive: (food: Food) => void;
  onRestore: (food: Food) => void;
}

export function FoodEditorSheet({ target, onClose, onArchive, onRestore }: FoodEditorSheetProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const title = target?.kind === 'edit' ? 'Edit food' : 'New food';
  // A new food opens with the keyboard on the name; editing doesn't pop the keyboard up.
  const focus = target?.kind === 'new' ? nameRef : undefined;
  return (
    <BottomSheet open={target !== null} onClose={onClose} title={title} initialFocus={focus}>
      {target?.kind === 'new' && (
        <FoodForm
          key={target.id}
          initial={{ name: target.name }}
          submitLabel="Save food"
          nameRef={nameRef}
          onSubmit={async (input) => {
            await createFood(input);
            onClose();
          }}
        />
      )}
      {target?.kind === 'edit' && (
        <FoodForm
          key={target.food.id}
          initial={target.food}
          submitLabel="Save"
          nameRef={nameRef}
          onSubmit={async (input) => {
            await updateFood(target.food.id, input);
            onClose();
          }}
          secondary={
            target.food.archived ? (
              <button
                type="button"
                class="btn btn-secondary"
                onClick={() => onRestore(target.food)}
              >
                Restore
              </button>
            ) : (
              <button
                type="button"
                class="btn btn-secondary"
                onClick={() => onArchive(target.food)}
              >
                Archive
              </button>
            )
          }
        />
      )}
      {target?.kind === 'edit' && (
        <p class="sheet-note">
          Changes apply from now on. Entries you already logged keep their calories.
        </p>
      )}
    </BottomSheet>
  );
}
