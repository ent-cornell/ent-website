import { useCallback, useState } from "react";
import PersonDialog from "./PersonDialog";

/** [dialog to render, function that opens a person in it]. */
export function usePersonDialog() {
  const [person, setPerson] = useState(null);
  const close = useCallback(() => setPerson(null), []);
  const dialog = person && <PersonDialog person={person} onOpen={setPerson} onClose={close} />;
  return [dialog, setPerson];
}
