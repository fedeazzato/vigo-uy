import { useState, useEffect, FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { FormError, FieldMessage } from '../components/UI'
import EntryFormShell, { NotesField, ShareCheckbox } from '../components/EntryFormShell'
import { LabelGlyph } from '../components/LabelGlyph'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { parseLocaleNumber, todayIsoDate, validateIsoDate } from '../lib/format'
import { useEntrySubmit } from '../lib/useEntrySubmit'
import { useFieldErrors } from '../lib/fieldErrors'
import rawMantenimiento from '../data/mantenimiento.json'
import type { MantenimientoData } from '../types'
import formStyles from '../styles/formControls.module.css'
import CityCombobox from '../components/CityCombobox'
import { confirmDialog } from '../lib/confirmDialog'

const mantenimiento = rawMantenimiento as MantenimientoData
const KNOWN_DEALERS = [...new Set(mantenimiento.dealerPrices.map((d) => d.dealer))]

export default function NewServiceEntryPage() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { user } = useAuth()
  const navigate = useNavigate()
  // A service draft from the car's odometer (specs/car-service-reminders-a4.md R3): ?km=15230&tipo=Service%20de%2015.000%20km
  // prefills a NEW entry only; nothing is saved until the owner submits the form.
  const [params] = useSearchParams()
  const draftKm = !isEdit && /^\d{1,6}$/.test(params.get('km') ?? '') ? (params.get('km') as string) : ''
  const draftType = !isEdit ? (params.get('tipo') ?? '').slice(0, 80) : ''

  const [serviceDate, setServiceDate] = useState(todayIsoDate())
  const [odometerKm, setOdometerKm] = useState(draftKm)
  const [dealer, setDealer] = useState('')
  const [serviceType, setServiceType] = useState(draftType)
  const [costUyu, setCostUyu] = useState('')
  const [city, setCity] = useState('')
  const [notes, setNotes] = useState('')
  const [isPublic, setIsPublic] = useState(true)

  const [loading, setLoading] = useState(isEdit)
  const { submitting, error, setError, submit } = useEntrySubmit('service')
  const fields = useFieldErrors(setError)
  // Any change flips this on; Cancel then asks before discarding.
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!isEdit || !supabase) return
    supabase
      .from('service_entries')
      .select('*')
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        if (error || !data) {
          setError('No pudimos abrir este registro. Revisá tu conexión y probá de nuevo.')
        } else {
          setServiceDate(data.service_date)
          setOdometerKm(String(data.odometer_km))
          setDealer(data.dealer)
          setServiceType(data.service_type)
          setCostUyu(String(data.cost_uyu))
          // fallow-ignore-next-line code-duplication -- per-field edit hydration necessarily mirrors the sibling form
          setCity(data.city ?? '')
          setNotes(data.notes ?? '')
          setIsPublic(data.is_public)
        }
        setLoading(false)
      })
  }, [id, isEdit, setError])

  // fallow-ignore-next-line code-duplication -- both simple entry forms open handleSubmit with the same guard + date-format check
  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !user) return
    fields.clear()

    const dateError = validateIsoDate(serviceDate)
    if (dateError) {
      fields.fail('service-date', dateError)
      return
    }
    const km = parseLocaleNumber(odometerKm)
    const cost = parseLocaleNumber(costUyu)
    if (km === undefined || !Number.isFinite(km) || km < 0) {
      fields.fail('service-km', 'Escribí el kilometraje solo con números (por ejemplo 45000).')
      return
    }
    if (cost === undefined || !Number.isFinite(cost) || cost < 0) {
      fields.fail('service-cost', 'Escribí el costo solo con números (por ejemplo 7500).')
      return
    }
    if (!dealer.trim() || !serviceType.trim()) {
      fields.fail(dealer.trim() ? 'service-type' : 'service-dealer', 'Completá el taller y el tipo de service.')
      return
    }

    const payload = {
      service_date: serviceDate,
      odometer_km: Math.round(km),
      dealer: dealer.trim(),
      service_type: serviceType.trim(),
      cost_uyu: cost,
      city: city.trim() || null,
      notes: notes.trim() || null,
      is_public: isPublic,
    }

    const client = supabase
    await submit(() =>
      isEdit
        ? client.from('service_entries').update(payload).eq('id', id!)
        : client.from('service_entries').insert({ ...payload, user_id: user.id })
    )
  }

  async function handleCancel() {
    if (dirty && !(await confirmDialog('¿Descartar los cambios sin guardar?'))) return
    void navigate('/mi-vigo/registros')
  }

  return (
    <EntryFormShell
      icon="maintenance"
      title={isEdit ? 'Editar costo de service' : 'Nuevo costo de service'}
      subtitle="Registrá una visita al taller para llevar tu historial y aportar a la comunidad."
      // fallow-ignore-next-line code-duplication -- both simple entry forms open with the same shell props and date field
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
            <label className={formStyles.label} htmlFor="service-date">
              <LabelGlyph name="calendar" />
              Fecha
            </label>
            <input
              id="service-date"
              required
              type="date"
              className={formStyles.input}
              value={serviceDate}
              onChange={(e) => setServiceDate(e.target.value)}
              {...fields.attrs('service-date')}
            />
            <FieldMessage id="service-date" invalid={fields.invalid} />
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="service-km">
              <LabelGlyph name="distance" />
              Kilometraje
            </label>
            <input
              id="service-km"
              required
              type="text"
              inputMode="numeric"
              className={formStyles.input}
              value={odometerKm}
              onChange={(e) => setOdometerKm(e.target.value)}
              placeholder="45000"
              {...fields.attrs('service-km')}
            />
            <FieldMessage id="service-km" invalid={fields.invalid} />
          </div>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="service-dealer">
            <LabelGlyph name="building" />
            Taller
          </label>
          <input
            id="service-dealer"
            required
            type="text"
            className={formStyles.input}
            value={dealer}
            onChange={(e) => setDealer(e.target.value)}
            placeholder="Nombre del taller"
            {...fields.attrs('service-dealer')}
          />
          <FieldMessage id="service-dealer" invalid={fields.invalid} />
          <span className={formStyles.hint}>Talleres conocidos: {KNOWN_DEALERS.join(', ')}</span>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="service-type">
            <LabelGlyph name="maintenance" />
            Tipo de service
          </label>
          <input
            id="service-type"
            required
            type="text"
            className={formStyles.input}
            value={serviceType}
            onChange={(e) => setServiceType(e.target.value)}
            placeholder="Ej: service de 15.000 km"
            {...fields.attrs('service-type')}
          />
          <FieldMessage id="service-type" invalid={fields.invalid} />
        </div>

        <div className={formStyles.row}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="service-cost">
              <LabelGlyph name="costs" />
              Costo (UYU)
            </label>
            <input
              id="service-cost"
              required
              type="text"
              inputMode="decimal"
              className={formStyles.input}
              value={costUyu}
              onChange={(e) => setCostUyu(e.target.value)}
              placeholder="7500"
              {...fields.attrs('service-cost')}
            />
            <FieldMessage id="service-cost" invalid={fields.invalid} />
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="service-city">
              <LabelGlyph name="pin" />
              Ciudad
            </label>
            <CityCombobox id="service-city" value={city} onChange={setCity} placeholder="Montevideo" />
          </div>
        </div>

        <NotesField
          id="service-notes"
          value={notes}
          onChange={setNotes}
          placeholder="Lo que quieras contar (opcional)"
        />

        <ShareCheckbox checked={isPublic} onChange={setIsPublic} />

        <button type="submit" className={formStyles.submitBtn} disabled={submitting}>
          {submitting ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Guardar'}
        </button>
      </form>
    </EntryFormShell>
  )
}
