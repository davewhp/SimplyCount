import { redirect } from "next/navigation";

// La página principal lleva al inicio de sesión.
export default function Home() {
  redirect("/login");
}
