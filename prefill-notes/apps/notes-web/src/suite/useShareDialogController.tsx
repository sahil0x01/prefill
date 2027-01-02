import { useShareDialogState, type ShareDialogInput } from "./useShareDialogState";
import { shareDialogActions } from "./shareDialogActions";
import { shareDialogPeopleActions } from "./shareDialogPeopleActions";
import { changedSheets } from "./share-sheets";

export function useShareDialogController(input: ShareDialogInput) {
  const state = useShareDialogState(input.item);
  const sharing = shareDialogActions(state, input);
  const people = shareDialogPeopleActions(state, input);
  const { type, document } = input.item.data;
  const changed = state.share && type === "docs" ? changedSheets(document, input.items ?? [], state.share.updated_at) : [];
  return { ...state, ...sharing, ...people, changed, item: input.item, onClose: input.onClose };
}
