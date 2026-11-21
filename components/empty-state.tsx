// Estado vacío con la ilustración del libro contable. Se usa cuando una lista aún no tiene datos.
import Image from "next/image";
import ilustracion from "@/public/estado-vacio.png";

export default function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="sc-empty">
      <Image src={ilustracion} alt="" sizes="240px" className="sc-empty-img" />
      <p className="sc-empty-title">{title}</p>
      {children && <div className="sc-empty-text">{children}</div>}
    </div>
  );
}
