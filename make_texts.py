# Тексты страницы берём из приложения, чтобы слова в них не расходились:
# python3 make_texts.py <путь к lib/l10n.dart>
import json, re, sys
src = open(sys.argv[1], encoding='utf-8').read()
KEYS = '''cityA cityB stopA stopB driversNearby atStop fromHome homePlus perSeat sum howManySeats homeAddress
homeAddressNeeded payDriverHow cash toCard booked bookedSeats call cancelBooking driverCard copied transferNote cashNote
genderQ genderWhy male female legendMale legendFemale legendFree totalToDriver bookFree phoneAfterBook
homeCounting homeNeedGeo recount geoRough geoDenied geoFailed geoSearching geoOk geoFar boardAt homeSurcharge wait retry needName driverId no itsYou
noTrips cancelBookingQ ownTrip cashOnly goWhenFull bag bagWhy other otherWhy otherName otherPhone whoSeats whoSeatsWhy switchQ
switchYes cardLater loadingNow onWayHere bookedLoading bookedLoadingHome homeOff help share licensed rider waitAsk waitTill waitOn
waitStop waitOther paidOk myBooking findMore rideToYou rideBoarding rideHere rideSeated rideOnWay rideAtDest toPay iPaid claimWait
debtTitle debtWhy swap back riderStop riderHome waitTitle waitPrice anyPrice homeHereQ homeHereWhy homeHereYes homeHereNo
homeHereStop botOff botOffOpen receipt stopPaused stopBanned stopWhy stopWrite'''.split()
ERRORS = '''network driver_busy no_seats no_trip trip_started already_booked own_trip too_far bad_time no_booking already_seated
driver_coming has_debt bad_status one_booking home_off home_late bad_phone paused banned'''.split()

def read(block):
    out = {}
    for m in re.finditer(r"'(\w+)':\s*'((?:[^'\\]|\\.)*)'", block):
        out[m[1]] = m[2].replace("\\u00A0", '\u00a0').replace("\\n", '\n').replace("\\'", "'")
    return out

ru, uz = src.index('const _ru'), src.index('const _uz')
main = {'ru': read(src[ru:uz]), 'uz': read(src[uz:src.index('/// Перевод по ключу.')])}
err = src[src.index('String errText'):]
err = err[:err.index('/// «Сегодня')]
cut = err.index('const uz')
errors = {'ru': read(err[:cut]), 'uz': read(err[cut:])}
col = src[src.index('String colorName'):]
col = col[:col.index('return')]
cut = col.index('const uz')
colors = {'ru': read(col[:cut]), 'uz': read(col[cut:])}
T = {l: {**{k: main[l][k] for k in KEYS}, 'errors': {k: errors[l][k] for k in ERRORS},
         'colors': {k: v.lower() for k, v in colors[l].items()}} for l in ('uz', 'ru')}
print('// Собрано из текстов приложения, руками не править: см. make_texts.py')
print('window.TEXTS = ' + json.dumps(T, ensure_ascii=False, indent=1) + ';')
