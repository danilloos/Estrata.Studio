import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Tarefas. Desenho próprio. */
export function TarefasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.5 2.4h7v4.4h-7z" {...props}>
      <path d="M5 4.5h14v16H5zM8.5 13.5l2.5 2.5 4.5-5" />
    </NavIconBase>
  );
}
