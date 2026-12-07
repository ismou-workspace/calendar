import type { Translation } from '@ismou-workspace/translations';
import type { CalendarMessages } from './en';

/** "lundi 3 juin" → "Lundi 3 juin": a date opening a sentence. */
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1);

export const fr: Translation<CalendarMessages> = {
  layout: {
    appName: 'Agenda',
    readOnly: 'Accès en lecture seule',
    backToCalendar: 'Retour à l’agenda',
  },
  views: {
    labels: {
      month: 'Mois',
      week: 'Semaine',
      day: 'Jour',
      agenda: 'Planning',
    },
    view: 'Vue',
    today: 'Aujourd’hui',
    allDay: 'Toute la journée',
    newEvent: 'Nouvel événement',
    loadFailed: 'Impossible de charger les événements',
    nothingPlanned: 'Rien de prévu',
    nothingPlannedDescription: 'Aucun événement dans les prochains jours.',
  },
  calendars: {
    navigation: 'Agendas',
    loadFailed: 'Impossible de charger les agendas',
    shared: 'Partagés avec moi',
    mine: 'Mes agendas',
    other: 'Autres',
    unavailable: 'Injoignable pour l’instant : ses agendas manquent.',
    birthdays: 'Anniversaires',
    showBirthdays: 'Afficher les anniversaires',
    hideBirthdays: 'Masquer les anniversaires',
    show: (name: string) => `Afficher ${name}`,
    hide: (name: string) => `Masquer ${name}`,
    sharedBy: (owner: string) => `Partagé par ${owner}`,
    sharedWithYou: 'Partagé avec vous',
    actionsFor: (name: string) => `Actions pour ${name}`,
    whoHasAccess: 'Personnes ayant accès',
    newIn: (provider: string) => `Nouvel agenda dans ${provider}`,
    empty: 'Aucun agenda pour l’instant.',
    form: {
      createTitle: 'Nouvel agenda',
      editTitle: 'Modifier l’agenda',
      createDescription:
        'Regroupez des événements dans un agenda, puis partagez tout l’agenda en une fois.',
      editDescription: 'Toutes les personnes avec qui il est partagé voient la modification.',
      provider: 'Conservé dans',
      name: 'Nom',
      invalidName: 'Saisissez un nom de 80 caractères maximum.',
      color: 'Couleur',
      colors: {
        blue: 'Bleu',
        cyan: 'Turquoise',
        green: 'Vert',
        violet: 'Violet',
        yellow: 'Jaune',
        orange: 'Orange',
        red: 'Rouge',
      },
      failed: 'Impossible d’enregistrer l’agenda',
      create: 'Créer l’agenda',
    },
    share: {
      title: (name: string) => `Partager « ${name} »`,
      description:
        'Les personnes que vous ajoutez voient tous les événements de l’agenda ; les rédacteurs peuvent aussi les modifier.',
    },
    delete: {
      title: (name: string) => `Supprimer « ${name} » ?`,
      description:
        'Ses événements sont supprimés avec lui, pour toutes les personnes avec qui il est partagé. Cette action est irréversible.',
      failed: 'Impossible de supprimer l’agenda',
      submit: 'Supprimer l’agenda',
    },
  },
  events: {
    newTitle: 'Nouvel événement',
    editTitle: 'Modifier l’événement',
    readOnly: 'Votre accès à cet agenda ne vous permet pas de modifier ses événements.',
    fromProvider: (app: string) => `Il se trouve dans ${app} : une modification y est enregistrée.`,
    openIn: (app: string) => `Ouvrir dans ${app}`,
    series: 'Les modifications s’appliquent à toutes les occurrences de la série.',
    viewerTimeZone: 'Les heures sont indiquées dans votre fuseau horaire.',
    eventTimeZone: (timeZone: string) =>
      `Les heures sont indiquées dans le fuseau ${timeZone}, où l’événement a été créé.`,
    title: 'Titre',
    calendar: 'Agenda',
    pickCalendar: 'Choisir un agenda',
    sharedIn: (provider: string) => `${provider}, partagés avec vous`,
    allDay: 'Toute la journée',
    starts: 'Début',
    startTime: 'Heure de début',
    ends: 'Fin',
    endTime: 'Heure de fin',
    repeats: 'Répétition',
    frequencies: {
      none: 'Aucune',
      daily: 'Quotidienne',
      weekly: 'Hebdomadaire',
      monthly: 'Mensuelle',
      yearly: 'Annuelle',
    },
    interval: 'Intervalle',
    intervalHint: 'en jours, semaines, mois ou années',
    seriesEnds: 'Fin',
    seriesEnd: 'Fin de la série',
    endKinds: {
      never: 'Jamais',
      until: 'Jusqu’au',
      count: 'Nombre de fois',
    },
    lastDay: 'Dernier jour',
    count: 'Nombre d’occurrences',
    location: 'Lieu',
    notes: 'Notes',
    validation: {
      title: 'Saisissez un titre de 200 caractères maximum.',
      end: 'L’événement doit se terminer après son début.',
      start: 'Saisissez un début valide.',
    },
    movesAcross: (provider: string) =>
      `Il part dans ${provider} : il y est créé, puis supprimé ici, sans ses occurrences supprimées.`,
    saveFailed: 'Impossible d’enregistrer l’événement',
    deleteFailed: 'Impossible de supprimer l’événement',
    deleteOne: 'Supprimer cette occurrence',
    deleteAll: 'Supprimer toute la série',
    create: 'Créer l’événement',
    noCalendar: 'Aucun agenda où ajouter l’événement',
    noCalendarDescription:
      'Aucun de vos agendas n’accepte de nouvel événement, et vous ne pouvez pas en créer.',
  },
  search: {
    placeholder: 'Rechercher dans Agenda',
    upcoming: 'À venir',
    past: 'Passés',
    calendars: 'Agendas',
    label: 'Rechercher dans les événements',
    results: (words: string) =>
      `Tous les événements correspondant à « ${words} », à toutes les dates.`,
    loadFailed: 'Impossible de rechercher les événements',
    nothingFound: 'Aucun événement trouvé',
    nothingFoundDescription: (words: string) =>
      `Aucun événement ne correspond à « ${words} », à aucune date.`,
  },
  birthdays: {
    title: (name: string) => `Anniversaire de ${name}`,
    description: (date: string, provider: string) =>
      `${capitalized(date)}. Les anniversaires proviennent de vos contacts : modifiez-les dans ${provider}.`,
    open: (provider: string) => `Ouvrir dans ${provider}`,
  },
};
