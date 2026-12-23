import { ExternalLink } from 'lucide-react';
import { useTranslation } from '../../i18n';

export default function GoogleMapsRouteButton({ url }: { url: string | null }) {
  const { t } = useTranslation();
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-3 text-center text-body font-semibold text-accent-text"
    >
      <ExternalLink size={16} className="shrink-0" />
      {t('transit.external.open')}
    </a>
  );
}
