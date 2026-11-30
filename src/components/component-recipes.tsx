import { useEffect, useRef, useState } from "react";
import { ChevronRight, Plus, X } from "lucide-react";
import type { Ingredient, Workspace } from "@/lib/backend/types";
import { usePreparationMutation } from "@/lib/backend/use-preparation-mutation";
import { formatUnitDisplay } from "@/lib/units";
import styles from "./menu-page.module.css";

export default function ComponentRecipes({
  data,
  reload,
}: {
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const components = data.ingredients.filter(
    (item) => item.kind === "prepared",
  );

  function openRecipe(button: HTMLButtonElement, id: string) {
    trigger.current = button;
    setNotice("");
    setEditing(id);
  }

  function closeRecipe() {
    setEditing(null);
    trigger.current?.focus();
  }

  if (data.preparationRecipes === undefined) {
    return (
      <div className="backend-card">
        <h2>Production recipes need database setup</h2>
        <p>
          Apply the kitchen preparation migration to manage production recipes.
        </p>
      </div>
    );
  }

  return (
    <div className={styles.componentLayout} data-editing={editing !== null}>
      <section
        className={styles.panel}
        aria-labelledby="component-recipes-title"
      >
        <div className={styles.componentHeading}>
          <h2 id="component-recipes-title">Production Recipes</h2>
          <button
            className={styles.primary}
            type="button"
            onClick={(event) => openRecipe(event.currentTarget, "new")}
          >
            <Plus size={16} aria-hidden="true" /> New production recipe
          </button>
        </div>
        <p className={styles.componentNotice} role="status">
          {notice}
        </p>
        {components.length === 0 ? (
          <p>No production recipes yet.</p>
        ) : (
          <ul className={styles.componentList}>
            {components.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={editing === item.id}
                  onClick={(event) => openRecipe(event.currentTarget, item.id)}
                >
                  <strong>{item.name}</strong>
                  <small>{item.availableStock ?? 0} portions available</small>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing !== null && (
        <ComponentForm
          key={editing}
          selected={components.find((item) => item.id === editing)}
          data={data}
          reload={reload}
          onClose={closeRecipe}
          onSaved={() => {
            setNotice("Production recipe saved.");
            closeRecipe();
          }}
        />
      )}
    </div>
  );
}

function ComponentForm({
  selected,
  data,
  reload,
  onSaved,
  onClose,
}: {
  onSaved: () => void;
  onClose: () => void;
  selected?: Ingredient;
  data: Workspace;
  reload: () => Promise<void>;
}) {
  const [id] = useState(() => selected?.id ?? crypto.randomUUID());
  const [name, setName] = useState(selected?.name ?? "");
  const [recipes, setRecipes] = useState(
    () =>
      data.preparationRecipes
        ?.filter((r) => r.componentId === selected?.id)
        .map((r) => ({
          ingredientId: r.ingredientId,
          quantity: String(r.quantity),
        })) ?? [],
  );
  const { busy, message, save } = usePreparationMutation(reload);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <form
      className={styles.panel}
      onSubmit={(e) => {
        e.preventDefault();
        void save(
          "preparation/components",
          {
            id,
            name,
            recipes: recipes.map((r) => ({
              ...r,
              quantity: Number(r.quantity),
            })),
          },
          "Production recipe saved.",
        ).then((ok) => {
          if (ok) onSaved();
        });
      }}
    >
      <h2 ref={heading} tabIndex={-1}>
        {selected ? "Edit" : "New"} production recipe
      </h2>
      <fieldset className={styles.componentFields} disabled={busy}>
        <label>
          Prepared item name
          <input
            required
            maxLength={120}
            value={name}
            placeholder="e.g. Cooked rice"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p>Enter the raw ingredients needed for one prepared portion.</p>
        {recipes.map((r, index) => (
          <div className={styles.componentRecipeRow} key={index}>
            <label>
              Raw ingredient {index + 1}
              <select
                required
                value={r.ingredientId}
                onChange={(e) =>
                  setRecipes((rows) =>
                    rows.map((row, i) =>
                      i === index
                        ? { ...row, ingredientId: e.target.value }
                        : row,
                    ),
                  )
                }
              >
                <option value="">Choose raw ingredient</option>
                {data.ingredients
                  .filter((i) => i.kind !== "prepared")
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({formatUnitDisplay(i.unit)})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Amount per portion
              <input
                type="number"
                min="0.0001"
                max="1000000000"
                step="0.0001"
                required
                value={r.quantity}
                onChange={(e) =>
                  setRecipes((rows) =>
                    rows.map((row, i) =>
                      i === index ? { ...row, quantity: e.target.value } : row,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              aria-label={`Remove raw ingredient ${index + 1}`}
              onClick={() =>
                setRecipes((rows) => rows.filter((_, i) => i !== index))
              }
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        <div className={styles.recipeActions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              setRecipes((rows) => [
                ...rows,
                { ingredientId: "", quantity: "" },
              ])
            }
          >
            Add raw ingredient
          </button>
          <button
            className={styles.primary}
            type="submit"
            disabled={!recipes.length}
          >
            {busy ? "Saving…" : "Save production recipe"}
          </button>
        </div>
      </fieldset>
      {message && (
        <p className="backend-message" role="alert">
          {message}
        </p>
      )}
    </form>
  );
}
