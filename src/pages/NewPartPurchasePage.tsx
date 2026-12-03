import { useState, useEffect, FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { FormError, FieldMessage } from '../components/UI'
import EntryFormShell, { NotesField, RatingField, ShareCheckbox } from '../components/EntryFormShell'
import { LabelGlyph } from '../components/LabelGlyph'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { parseLocaleNumber, todayIsoDate, validateIsoDate } from '../lib/format'
import { useEntrySubmit } from '../lib/useEntrySubmit'
import { useFieldErrors } from '../lib/fieldErrors'
import { isAccessoryCategory, PURCHASE_CATEGORY_GROUPS } from '../lib/purchaseCatalog'
import {
  canonicalizeStoreUrl,
  suggestImageFromStoreUrl,
  suggestStoreFromUrl,
  suggestTitleFromStoreUrl,
} from '../lib/storeLinks'
import PurchaseThumbnail from '../components/PurchaseThumbnail'
import formStyles from '../styles/formControls.module.css'
import CityCombobox from '../components/CityCombobox'
import { confirmDialog } from '../lib/confirmDialog'

export default function NewPartPurchasePage() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { user } = useAuth()
  const navigate = useNavigate()

  const [purchaseDate, setPurchaseDate] = useState(todayIsoDate())
  const [category, setCategory] = useState(PURCHASE_CATEGORY_GROUPS[0]?.categories[0]?.id ?? 'otros')
  const [item, setItem] = useState('')
  const [store, setStore] = useState('')
  const [priceUyu, setPriceUyu] = useState('')
  const [odometerKm, setOdometerKm] = useState('')
  const [city, setCity] = useState('')
  const [rating, setRating] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [link, setLink] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [isPublic, setIsPublic] = useState(true)

  const shouldShowOdometer = !isAccessoryCategory(category)
  const productPlaceholder =
    category === 'ev-chargers'
      ? 'Ej: Cargador portátil de 7,4 kW'
      : category === 'carlinkit'
        ? 'Ej: Adaptador inalámbrico para Android Auto'
        : category === 'floor-mats'
          ? 'Ej: Alfombra tipo bandeja para Vigo'
          : category === 'keychains'
            ? 'Ej: Llavero personalizado de la Vigo'
            : category === 'electrical'
              ? 'Ej: Cable de carga para Wallbox'
              : category === 'cubiertas'
                ? 'Ej: 4 cubiertas Kumho 215/60 R17'
                : category === 'filtro-cabina'
                  ? 'Ej: Filtro de cabina original'
                  : category === 'escobillas'
                    ? 'Ej: Escobillas limpiaparabrisas 24"'
                    : category === 'bateria-12v'
                      ? 'Ej: Batería 12V 60Ah'
                      : category === 'pastillas-freno'
                        ? 'Ej: Pastillas de freno delanteras'
                        : category === 'parabrisas'
                          ? 'Ej: Parabrisas delantero'
                          : category === 'vidrios-laterales'
                            ? 'Ej: Vidrio lateral delantero izquierdo'
                            : category === 'espejos'
                              ? 'Ej: Espejo retrovisor izquierdo'
                              : category === 'carroceria'
                                ? 'Ej: Guardabarros delantero'
                                : category === 'luces'
                                  ? 'Ej: Óptica LED delantera'
                                  : 'Ej: Repuesto o pieza adicional'

  const [loading, setLoading] = useState(isEdit)
  const { submitting, error, setError, submit } = useEntrySubmit('compra')
  const fields = useFieldErrors(setError)
  // Any change flips this on; Cancel then asks before discarding.
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!isEdit || !supabase) return
    supabase
      .from('part_purchases')
      .select('*')
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        if (error || !data) {
          setError('No pudimos abrir esta compra. Revisá tu conexión y probá de nuevo.')
        } else {
          setPurchaseDate(data.purchase_date)
          setCategory(data.category)
          setItem(data.item)
          setStore(data.store)
          setPriceUyu(String(data.price_uyu))
          setOdometerKm(data.odometer_km != null ? String(data.odometer_km) : '')
          setCity(data.city ?? '')
          setRating(data.rating)
          setNotes(data.notes ?? '')
          setLink(data.link ?? '')
          setImageUrl(data.image_url ?? '')
          setIsPublic(data.is_public)
        }
        setLoading(false)
      })
  }, [id, isEdit, setError])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !user) return
    fields.clear()

    const dateError = validateIsoDate(purchaseDate)
    if (dateError) {
      fields.fail('purchase-date', dateError)
      return
    }
    const price = parseLocaleNumber(priceUyu)
    if (price === undefined || !Number.isFinite(price) || price < 0) {
      fields.fail('purchase-price', 'Escribí el precio solo con números (por ejemplo 12000).')
      return
    }
    const km = parseLocaleNumber(odometerKm) ?? null
    if (km != null && (!Number.isFinite(km) || km < 0)) {
      fields.fail('purchase-km', 'Escribí el kilometraje solo con números (por ejemplo 45000).')
      return
    }
    if (!item.trim() || !store.trim()) {
      fields.fail(item.trim() ? 'purchase-store' : 'purchase-item', 'Completá qué compraste y dónde.')
      return
    }
    // Cleaned again here (not just on blur) in case the field never blurred
    // before submit -- idempotent, so re-cleaning an already-clean link is
    // a no-op.
    const trimmedLink = canonicalizeStoreUrl(link.trim())
    if (trimmedLink && !/^https?:\/\//i.test(trimmedLink)) {
      fields.fail(
        'purchase-link',
        'El link tiene que ser una dirección web completa (empieza con https://). Copialo de la barra del navegador.'
      )
      return
    }
    const trimmedImageUrl = imageUrl.trim()
    if (trimmedImageUrl && !/^https?:\/\//i.test(trimmedImageUrl)) {
      fields.fail(
        'purchase-image',
        'El link de la foto tiene que empezar con https://. Copialo con clic derecho sobre la foto.'
      )
      return
    }

    const payload = {
      purchase_date: purchaseDate,
      category,
      item: item.trim(),
      store: store.trim(),
      price_uyu: price,
      odometer_km: km != null ? Math.round(km) : null,
      city: city.trim() || null,
      rating,
      notes: notes.trim() || null,
      link: trimmedLink || null,
      image_url: trimmedImageUrl || null,
      is_public: isPublic,
    }

    const client = supabase
    await submit(() =>
      isEdit
        ? client.from('part_purchases').update(payload).eq('id', id!)
        : client.from('part_purchases').insert({ ...payload, user_id: user.id })
    )
  }

  async function handleCancel() {
    if (dirty && !(await confirmDialog('¿Descartar los cambios sin guardar?'))) return
    void navigate('/mi-vigo/registros')
  }

  return (
    <EntryFormShell
      icon="cart"
      title={isEdit ? 'Editar compra' : 'Nueva compra'}
      subtitle="Registrá un repuesto o accesorio que compraste para llevar tus gastos y recomendar (o no) dónde comprar."
      loading={loading}
      submitting={submitting}
      onCancel={handleCancel}
    >
      {error && <FormError scroll={!fields.invalid}>{error}</FormError>}

      <form
        className={formStyles.form}
        onSubmit={handleSubmit}
        onChange={(e) => {
          setDirty(true)
          fields.onFormChange(e)
        }}
      >
        <div className={formStyles.row}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="purchase-date">
              <LabelGlyph name="calendar" />
              Fecha
            </label>
            <input
              id="purchase-date"
              required
              type="date"
              className={formStyles.input}
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              {...fields.attrs('purchase-date')}
            />
            <FieldMessage id="purchase-date" invalid={fields.invalid} />
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="purchase-category">
              Categoría
            </label>
            <select
              id="purchase-category"
              className={formStyles.input}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {PURCHASE_CATEGORY_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="purchase-item">
            <LabelGlyph name="parts" />
            ¿Qué compraste?
          </label>
          <input
            id="purchase-item"
            required
            type="text"
            className={formStyles.input}
            value={item}
            onChange={(e) => setItem(e.target.value)}
            placeholder={productPlaceholder}
            {...fields.attrs('purchase-item')}
          />
          <FieldMessage id="purchase-item" invalid={fields.invalid} />
          <span className={formStyles.hint}>Marca, modelo y medida ayudan mucho al resto.</span>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="purchase-link">
            <LabelGlyph name="link" />
            Link a la publicación (opcional)
          </label>
          <input
            id="purchase-link"
            type="url"
            className={formStyles.input}
            value={link}
            onChange={(e) => {
              const value = e.target.value
              setLink(value)
              if (!item.trim()) {
                const suggested = suggestTitleFromStoreUrl(value)
                if (suggested) setItem(suggested)
              }
              if (!store.trim()) {
                const suggestedStore = suggestStoreFromUrl(value)
                if (suggestedStore) setStore(suggestedStore)
              }
              if (!imageUrl.trim()) {
                const suggestedImage = suggestImageFromStoreUrl(value)
                if (suggestedImage) setImageUrl(suggestedImage)
              }
            }}
            // Search-result/share links carry a lot of tracking noise
            // (position, session ids, referral tags...) that shouldn't end
            // up saved and shown to the rest of the community -- clean it
            // down to the simplest form once the user's done pasting.
            onBlur={() => setLink((current) => canonicalizeStoreUrl(current.trim()))}
            placeholder="https://articulo.mercadolibre.com.uy/... (o Amazon, Temu, AliExpress, Alibaba, TiendaMia)"
            {...fields.attrs('purchase-link')}
          />
          <FieldMessage id="purchase-link" invalid={fields.invalid} />
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="purchase-image">
            <LabelGlyph name="camera" />
            Foto del producto (opcional)
          </label>
          <input
            id="purchase-image"
            type="url"
            className={formStyles.input}
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://... (clic derecho sobre la foto en la publicación → Copiar dirección de la imagen)"
            {...fields.attrs('purchase-image')}
          />
          <FieldMessage id="purchase-image" invalid={fields.invalid} />
          <PurchaseThumbnail src={imageUrl.trim() || null} alt={item || 'Vista previa'} />
        </div>

        <div className={formStyles.row}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="purchase-store">
              ¿Dónde?
            </label>
            <input
              id="purchase-store"
              required
              type="text"
              className={formStyles.input}
              value={store}
              onChange={(e) => setStore(e.target.value)}
              placeholder="Comercio o importador"
              {...fields.attrs('purchase-store')}
            />
            <FieldMessage id="purchase-store" invalid={fields.invalid} />
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="purchase-price">
              <LabelGlyph name="costs" />
              Precio (UYU)
            </label>
            <input
              id="purchase-price"
              required
              type="text"
              inputMode="decimal"
              className={formStyles.input}
              value={priceUyu}
              onChange={(e) => setPriceUyu(e.target.value)}
              placeholder="12000"
              {...fields.attrs('purchase-price')}
            />
            <FieldMessage id="purchase-price" invalid={fields.invalid} />
          </div>
        </div>

        <div className={formStyles.row}>
          {shouldShowOdometer && (
            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="purchase-km">
                <LabelGlyph name="distance" />
                Kilometraje
              </label>
              <input
                id="purchase-km"
                type="text"
                inputMode="numeric"
                className={formStyles.input}
                value={odometerKm}
                onChange={(e) => setOdometerKm(e.target.value)}
                placeholder="45000"
                {...fields.attrs('purchase-km')}
              />
              <FieldMessage id="purchase-km" invalid={fields.invalid} />
            </div>
          )}
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="purchase-city">
              <LabelGlyph name="pin" />
              Ciudad
            </label>
            <CityCombobox id="purchase-city" value={city} onChange={setCity} placeholder="Montevideo" />
          </div>
        </div>

        <RatingField
          label="¿Recomendás la compra?"
          value={rating}
          onChange={(v) => {
            setRating(v)
            setDirty(true)
          }}
        />

        <NotesField
          id="purchase-notes"
          value={notes}
          onChange={setNotes}
          placeholder="Plazo de entrega, atención, si volverías a comprar ahí..."
        />

        <ShareCheckbox checked={isPublic} onChange={setIsPublic} />

        <button type="submit" className={formStyles.submitBtn} disabled={submitting}>
          {submitting ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Guardar'}
        </button>
      </form>
    </EntryFormShell>
  )
}
