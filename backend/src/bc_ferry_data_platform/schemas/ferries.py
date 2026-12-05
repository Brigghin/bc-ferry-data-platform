"""Define response models for ferry routes and sailing times."""

from datetime import datetime, date, timezone

from pydantic import BaseModel, ConfigDict, field_validator


class Sailing(BaseModel):
    """Represents the information for a specific ferry departure."""
    model_config = ConfigDict(from_attributes=True)

    serviceDate: date
    scheduledTime: datetime | None = None #BC time zone
    actualDepartureTime: datetime | None = None #BC time zone
    actualArrivalTime: datetime | None = None #BC time zone
    capacityKnown: bool
    carCapacityKnown: bool
    oversizeCapacityKnown: bool
    fill: int
    carFill: int
    oversizeFill: int
    vesselName: str
    status: str
    observedAt: datetime | None = None
    APICapturedAt: datetime | None = None

    @field_validator(
        "scheduledTime", "actualDepartureTime", "actualArrivalTime", "observedAt", "APICapturedAt"
    )
    @classmethod
    def _naive_is_utc(cls, value: datetime | None) -> datetime | None:
        """SQLite returns naive datetimes; treat them as UTC so they serialize with an offset."""
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value


class Route(BaseModel):
    """Represents a ferry route with its scheduled departures."""
    model_config = ConfigDict(from_attributes=True)

    routeCode: str
    fromTerminalCode: str
    toTerminalCode: str
    sailingDuration: str
    sailings: list[Sailing]
