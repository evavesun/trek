import { useRef } from 'react';
import { DialogSection } from '../shared/DialogShell';
import NoteFormatToolbar from '../shared/NoteFormatToolbar';
import { TEXTAREA } from '../shared/dialogParts';

/** A Markdown field: its label, the formatting bar on the same line, the text under both. */
export default function MarkdownField({
  id,
  label,
  value,
  onChange,
  placeholder,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  maxLength?: number;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <DialogSection
      className="min-w-0"
      label={<label htmlFor={id}>{label}</label>}
      action={<NoteFormatToolbar textareaRef={ref} onChange={onChange} compact customTooltips />}
    >
      <textarea
        id={id}
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        maxLength={maxLength}
        placeholder={placeholder}
        className={`${TEXTAREA} resize-y`}
      />
    </DialogSection>
  );
}
