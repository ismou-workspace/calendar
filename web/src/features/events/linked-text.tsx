import { Link } from '@ismou-workspace/ui';

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g;

/** Text with its web addresses live, its lines kept. */
export function Linked({ text }: { text: string }) {
  return (
    <span className="whitespace-pre-line wrap-anywhere">
      {text.split(LINK).map((part, index) =>
        index % 2 ? (
          <Link key={index} href={part} target="_blank" rel="noreferrer">
            {part}
          </Link>
        ) : (
          part
        ),
      )}
    </span>
  );
}
